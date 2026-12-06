#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDGETS = path.join(ROOT, 'widgets');

const CANONICAL_CONTROLLABLE = new Set([
  'light.isOn', 'light.brightness', 'light.colorTemperature', 'light.transition',
  'climate.targetTemperature', 'climate.mode',
  'mediaplayer.command', 'mediaplayer.volume',
  'cover.position', 'cover.state', 'alarmcontrolpanel.state',
]);

const CANONICAL_VALUES = {
  'light.isOn': true,
  'light.brightness': 42,
  'climate.currentTemperature': 21.5,
  'climate.currentHumidity': 45,
  'climate.targetTemperature': 22,
  'climate.mode': 'heat',
  'mediaplayer.mediaTitle': 'Mock Title',
  'mediaplayer.mediaArtist': 'Mock Artist',
  'mediaplayer.state': 'playing',
  'mediaplayer.volume': 35,
  'cover.position': 42,
  'alarmcontrolpanel.state': 'disarmed',
  'lock.lockState': 'locked',
  'sensor.contactOpen': true,
  'sensor.occupancyDetected': false,
  'sensor.presenceDetected': false,
  'smokecodetector.smokeDetected': false,
  'smokecodetector.coDetected': false,
  'gasdetector.gasDetected': false,
  'sensor.gasDetected': null,
  'sensor.leakDetected': false,
  'sensor.co2': 800,
  'sensor.power': 120,
  'outlet.power.power': null,
  'sensor.voltage': 230,
  'outlet.power.voltage': null,
  'sensor.current': 0.52,
  'outlet.power.current': null,
  'sensor.energy': 125000,
  'outlet.power.energy': null,
};

const EXPECTED_TEXT = {
  'climate-comfort': ['22.0', '21.5°C', '45%'],
  'covers-blinds': ['Position: 42%'],
  'energy-monitor': ['240', '230 V', '0.52 A'],
  'light-group': ['All Off', '42%'],
  'media-remote': ['Mock Title', 'Mock Artist', 'playing', 'Vol 35'],
  'safety-board': ['Disarmed', 'Locked', 'Open', 'Clear', 'Dry', '800 ppm'],
};

const COMPOSITE_REJECTION = 'Device cannot control light.transition';

let ALL_LISTENERS = [];
let TIMERS = [];

function makeNode(tag) {
  return {
    tagName: tag, _children: [], _text: '', style: {}, value: '50', checked: true, className: '',
    get textContent() { return this._text + this._children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._children = []; this._text = String(v); },
    appendChild(c) { this._children.push(c); return c; },
    removeChild(c) { const i = this._children.indexOf(c); if (i >= 0) this._children.splice(i, 1); return c; },
    insertBefore(c) { this._children.unshift(c); return c; },
    replaceChild(n) { return n; },
    addEventListener(type, fn) { ALL_LISTENERS.push({ type, fn, node: this }); },
    removeEventListener() {},
    setAttribute(k, v) { this['attr_' + k] = v; },
    setAttributeNS(_ns, k, v) { this['attr_' + k] = v; },
    getAttribute(k) { return this['attr_' + k] ?? null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
    remove() {},
    focus() {}, blur() {},
    get firstChild() { return this._children[0] || null; },
  };
}

function makeDocument() {
  const root = makeNode('div');
  root.id = 'root';
  return {
    root,
    getElementById(id) { return id === 'root' ? root : null; },
    createElement(t) { return makeNode(t); },
    createElementNS(_ns, t) { return makeNode(t); },
    createTextNode(text) { return { nodeType: 3, textContent: String(text) }; },
    addEventListener() {}, removeEventListener() {},
    body: makeNode('body'),
  };
}

function makeSdk() {
  const calls = { onConfig: [], subscribe: [], callAction: [], queryHistory: [], log: [] };
  let configCb = null;
  const sdk = {
    onConfig(cb) { configCb = cb; calls.onConfig.push(true); },
    subscribe(deviceId, key, cb) {
      calls.subscribe.push({ deviceId, key });
      if (!Object.prototype.hasOwnProperty.call(CANONICAL_VALUES, key))
        throw new Error(`subscribe used '${key}', which is not a canonical key the smoke test knows`);
      queueMicrotask(() => cb(CANONICAL_VALUES[key]));
    },
    callAction(deviceId, action, params) {
      calls.callAction.push({ deviceId, action, params });
      if (params && typeof params === 'object' && 'light.transition' in params)
        return Promise.reject(COMPOSITE_REJECTION);
      return Promise.resolve({ status: 'Accepted', commandLogId: 'c1', deviceId });
    },
    queryHistory(deviceId, metric, range) {
      calls.queryHistory.push({ deviceId, metric, range });
      const now = Date.now();
      const telemetry = Array.from({ length: 12 }, (_, i) => ({
        id: String(i), recordedAtUtc: new Date(now - (11 - i) * 3600000).toISOString(),
        metricName: metric, numericValue: 100 + i * 5, textValue: null, boolValue: null, unit: 'W', quality: null,
      }));
      return Promise.resolve({ deviceId, fromUtc: telemetry[0].recordedAtUtc, toUtc: telemetry[11].recordedAtUtc, telemetry, stateEvents: [] });
    },
    log(level, message) { calls.log.push({ level, message }); },
  };
  return { sdk, calls, getConfigCb: () => configCb };
}

function boundConfigFor(manifest) {
  const cfg = {};
  const props = (manifest.configSchema && manifest.configSchema.properties) || {};
  for (const [k, v] of Object.entries(props)) if (v && 'default' in v) cfg[k] = v.default;
  for (const b of manifest.dataBindings || []) {
    if (b.type === 'Device') cfg[b.name] = '00000000-0000-4000-8000-000000000001';
    else if (b.type === 'DeviceList') cfg[b.name] = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];
    else if (b.type === 'Number') cfg[b.name] = 5;
    else if (b.type === 'String') cfg[b.name] = 'Test';
    else cfg[b.name] = 'room-or-scene-id';
  }
  return cfg;
}

function runBundle(jsPath, sdk, document) {
  ALL_LISTENERS = [];
  TIMERS = [];
  const window = { ReeveWidgetSDK: sdk };
  const sandbox = {
    window, document, console, Date, Math, JSON, Object, Array, Number, String, Boolean,
    parseFloat: Number.parseFloat, parseInt: Number.parseInt, isFinite: Number.isFinite, isNaN: Number.isNaN,
    setTimeout: (fn, ms) => { TIMERS.push({ fn, ms, cancelled: false }); return TIMERS.length; },
    clearTimeout: (id) => { if (typeof id === 'number' && TIMERS[id - 1]) TIMERS[id - 1].cancelled = true; },
    encodeURIComponent, decodeURIComponent,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(jsPath, 'utf8'), sandbox, { filename: jsPath });
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

const STUB_EVENT = { target: { value: '50', checked: true, getAttribute: () => null }, currentTarget: { value: '50' }, preventDefault() {}, stopPropagation() {} };

function fireType(type) {
  for (const reg of ALL_LISTENERS.slice()) {
    if (reg.type !== type) continue;
    try { reg.fn.call(reg.node, STUB_EVENT); }
    catch (e) { throw new Error(`'${type}' handler threw: ${e.message}`); }
  }
}

async function checkSafetyBoardCombinesDevices(jsPath) {
  const listeners = {};
  const sdk = {
    onConfig(cb) { sdk.configCb = cb; },
    subscribe(deviceId, key, cb) { listeners[deviceId + ' ' + key] = cb; },
    callAction() { return Promise.resolve({}); },
    queryHistory() { return Promise.resolve({ telemetry: [], stateEvents: [] }); },
    log() {},
  };
  const document = makeDocument();
  runBundle(jsPath, sdk, document);
  const a = '00000000-0000-4000-8000-00000000000a';
  const b = '00000000-0000-4000-8000-00000000000b';
  sdk.configCb({ sensors: [a, b] });
  const smoke = (deviceId) => listeners[deviceId + ' smokecodetector.smokeDetected'];
  if (!smoke(a) || !smoke(b)) throw new Error('safety-board did not subscribe every sensor device to smokecodetector.smokeDetected');
  smoke(a)(true);
  smoke(b)(false);
  if (!document.root.textContent.includes('Smoke!'))
    throw new Error('safety-board cleared the smoke tile when a second device reported no smoke while the first still reports smoke');
  smoke(b)(null);
  smoke(a)(false);
  if (document.root.textContent.includes('Smoke!') || !document.root.textContent.includes('Clear'))
    throw new Error('safety-board did not show the smoke tile as clear once every device reported no smoke');
  const lock = (deviceId) => listeners[deviceId + ' lock.lockState'];
  lock(a)('locked');
  lock(b)('unknown');
  if (document.root.textContent.includes('Locked'))
    throw new Error('safety-board showed the lock tile as "Locked" while a second lock reports an unknown state');
}

async function runEnergyHistory(jsPath, { step, energy, liveEnergy = true, rejectPower = false }) {
  const DAY = 24 * 3600 * 1000;
  const HOUR = 3600 * 1000;
  const now = Date.now();
  const start = now - DAY + step / 2;
  const counterSamples = (energy === 'baseline'
    ? [[now - 9 * DAY, 41000], [now - DAY - 3 * HOUR, 49700], [now - DAY - 10 * 60 * 1000, 50000], [now - HOUR, 52300]]
    : [[now - 9 * DAY, 41000], [now - 20 * HOUR, 50500], [now - HOUR, 52300]]);
  const state = { rejectEnergy: false };
  const queries = [];
  const listeners = {};
  const sdk = {
    onConfig(cb) { sdk.configCb = cb; },
    subscribe(_deviceId, key, cb) {
      listeners[key] = cb;
      if (key === 'sensor.power') queueMicrotask(() => cb(100));
    },
    callAction() { return Promise.resolve({}); },
    queryHistory(_deviceId, metric, range) {
      queries.push({ metric, range });
      const isEnergy = metric === 'sensor.energy' || metric === 'outlet.power.energy';
      if (isEnergy ? state.rejectEnergy : rejectPower) return Promise.reject('History is not available');
      if (metric !== 'sensor.power' && metric !== 'sensor.energy') return Promise.resolve({ telemetry: [], stateEvents: [] });
      const from = Date.parse(range.fromUtc);
      const to = Date.parse(range.toUtc);
      const rows = [];
      if (metric === 'sensor.power') for (let t = start; t <= now; t += step) rows.push([t, 100 + (rows.length % 7)]);
      else rows.push(...counterSamples);
      const telemetry = rows.filter(([t]) => t >= from && t <= to).slice(-range.limit).map(([t, v], i) => ({
        id: String(i), recordedAtUtc: new Date(t).toISOString(), metricName: metric, numericValue: v,
      }));
      return Promise.resolve({ telemetry, stateEvents: [] });
    },
    log() {},
  };
  const document = makeDocument();
  const settleAll = async () => { for (let i = 0; i < 10; i++) await settle(); };
  const count = (metric) => queries.filter((q) => q.metric === metric).length;
  runBundle(jsPath, sdk, document);
  sdk.configCb({ meter: '00000000-0000-4000-8000-000000000001', showSparkline: true });
  await settleAll();
  listeners['sensor.energy'](null);
  listeners['outlet.power.energy'](null);
  await settleAll();
  if (count('sensor.energy') || count('outlet.power.energy'))
    throw new Error('energy-monitor requested an energy baseline before the counter delivered a live value');
  if (liveEnergy) {
    listeners['sensor.energy'](52400);
    await settleAll();
    listeners['sensor.energy'](52400);
    await settleAll();
  }
  for (const { metric, range } of queries) {
    if (metric.endsWith('.energy')) {
      const from = Date.parse(range && range.fromUtc);
      const to = Date.parse(range && range.toUtc);
      const near = (t, want) => t >= want && t - want < 5000;
      if (!range || range.limit !== 1 || !near(from, now - 8 * DAY) || !near(to, now - DAY))
        throw new Error(`energy-monitor queried ${metric} history with ${JSON.stringify(range)}, expected the newest sample between 24 hours and 8 days old`);
    } else if (!range || range.limit !== 1000 || Date.parse(range.toUtc) - Date.parse(range.fromUtc) !== DAY) {
      throw new Error(`energy-monitor queried ${metric} history with ${JSON.stringify(range)}, expected the last 24 hours with a limit of 1000`);
    }
  }
  const expected = { 'sensor.power': 1, 'outlet.power.power': 1, 'sensor.energy': liveEnergy ? 1 : 0, 'outlet.power.energy': 0 };
  for (const [metric, want] of Object.entries(expected)) {
    const n = count(metric);
    if (n !== want) throw new Error(`energy-monitor queried ${metric} history ${n} time(s), expected ${want}`);
  }
  const strokes = [];
  const walk = (n) => { if (n && n.attr_stroke) strokes.push(n); (n && n._children || []).forEach(walk); };
  walk(document.root);
  const points = strokes.length ? (strokes[0].attr_d.match(/[ML]/g) || []).length : 0;
  const refresh = async () => {
    state.rejectEnergy = true;
    const timers = TIMERS.filter((t) => t.ms === 15 * 60 * 1000 && !t.cancelled);
    if (timers.length !== 1) throw new Error(`energy-monitor scheduled ${timers.length} refresh(es) of the energy baseline, expected one`);
    timers[0].cancelled = true;
    timers[0].fn();
    await settleAll();
    if (count('sensor.energy') !== 2 || count('outlet.power.energy') !== 0)
      throw new Error('energy-monitor did not send exactly one baseline request per live energy key on a refresh');
    return document.root.textContent;
  };
  return { text: document.root.textContent, points, refresh };
}

async function checkEnergyHistory(jsPath) {
  const full = await runEnergyHistory(jsPath, { step: 120 * 1000, energy: 'baseline' });
  if (full.points !== 48) throw new Error(`energy-monitor drew ${full.points} points for a full day of samples, expected 48`);
  if (!full.text.includes('Last 24h · averaged'))
    throw new Error('energy-monitor did not caption a full day of samples "Last 24h"');
  if (!full.text.includes('2.40 kWhLast 24h'))
    throw new Error('energy-monitor did not show the counter minus the newest sample before the last 24 hours as "2.40 kWh" "Last 24h"');
  if (!(await full.refresh()).includes('2.40 kWhLast 24h'))
    throw new Error('energy-monitor dropped the energy used when a later baseline request was rejected');

  const short = await runEnergyHistory(jsPath, { step: 10 * 1000, energy: 'none' });
  if (short.points !== 48) throw new Error(`energy-monitor drew ${short.points} points for 1000 samples, expected 48`);
  if (!short.text.includes('Last 2h · averaged'))
    throw new Error('energy-monitor did not state the 2 hours the returned samples cover in its sparkline caption');
  if (!short.text.includes('—Last 24h') || short.text.includes('kWh'))
    throw new Error('energy-monitor showed an energy figure for a counter with no sample between 24 hours and 8 days old');

  const silent = await runEnergyHistory(jsPath, { step: 120 * 1000, energy: 'baseline', liveEnergy: false });
  if (!silent.text.includes('—Last 24h') || silent.text.includes('kWh'))
    throw new Error('energy-monitor showed an energy figure for a counter with no live value');

  const rejected = await runEnergyHistory(jsPath, { step: 120 * 1000, energy: 'baseline', rejectPower: true });
  if (!rejected.text.includes('History unavailable') || rejected.text.includes('No power history yet'))
    throw new Error('energy-monitor did not show "History unavailable" when the power history request was rejected');
}

const failures = [];
let ok = 0;

for (const id of fs.readdirSync(WIDGETS).sort()) {
  const dir = path.join(WIDGETS, id);
  const jsPath = path.join(dir, 'widget.js');
  const manPath = path.join(dir, 'widget.json');
  if (!fs.existsSync(jsPath) || !fs.existsSync(manPath)) continue;
  const manifest = JSON.parse(fs.readFileSync(manPath, 'utf8'));
  const caps = new Set(manifest.capabilities || []);

  try {
    const m = makeSdk();
    const document = makeDocument();
    runBundle(jsPath, m.sdk, document);
    if (!m.calls.onConfig.length) throw new Error('did not register onConfig');
    m.getConfigCb()(boundConfigFor(manifest));
    await settle();
    if (caps.has('realtime') && !m.calls.subscribe.length) throw new Error('realtime widget never called subscribe()');
    if (caps.has('history-query') && !m.calls.queryHistory.length) throw new Error('history-query widget never called queryHistory()');

    const rendered = document.root.textContent;
    for (const text of EXPECTED_TEXT[id] || []) {
      if (!rendered.includes(text)) throw new Error(`typed canonical values did not render '${text}'`);
    }

    fireType('change'); fireType('input');
    const afterInputs = m.calls.callAction.length;
    fireType('click');
    const afterFirstTap = m.calls.callAction.length;
    fireType('click');
    const afterSecondTap = m.calls.callAction.length;
    await settle();

    if (caps.has('action-execute')) {
      if (afterSecondTap === 0) throw new Error('action-execute widget never called callAction() after firing controls');
      for (const c of m.calls.callAction) {
        if (!CANONICAL_CONTROLLABLE.has(c.action))
          throw new Error(`callAction used non-canonical key '${c.action}' (must be a controllable canonical key, never 'action')`);
        if (c.params && typeof c.params === 'object') {
          if (Object.prototype.hasOwnProperty.call(c.params, 'action'))
            throw new Error("callAction params contain a literal 'action' key");
          for (const k of Object.keys(c.params))
            if (!CANONICAL_CONTROLLABLE.has(k)) throw new Error(`composite callAction used non-canonical key '${k}'`);
        }
      }
      if (id === 'safety-board') {
        if (afterFirstTap !== afterInputs)
          throw new Error('safety-board sent an alarm command on the first tap; it must wait for the confirming second tap');
        if (afterSecondTap <= afterFirstTap)
          throw new Error('safety-board did not send the alarm command on the confirming second tap');
      }
      if (id === 'light-group') {
        const composite = m.calls.callAction.filter((c) => c.action === 'light.brightness' && c.params && typeof c.params === 'object');
        const plain = m.calls.callAction.filter((c) => c.action === 'light.brightness' && typeof c.params === 'number');
        if (!composite.length) throw new Error('light-group never sent the composite brightness + transition write');
        if (plain.length !== composite.length)
          throw new Error(`light-group fell back to a plain brightness write ${plain.length} time(s) after ${composite.length} rejected composite write(s)`);
      }
    }
    if (!m.calls.log.length) throw new Error('never called sdk.log()');
    if (id === 'safety-board') await checkSafetyBoardCombinesDevices(jsPath);
    if (id === 'energy-monitor') await checkEnergyHistory(jsPath);

    const m2 = makeSdk();
    runBundle(jsPath, m2.sdk, makeDocument());
    m2.getConfigCb()({});
    await settle();

    ok++;
    console.log(`  ok  ${id}  (subscribe×${m.calls.subscribe.length}, callAction×${m.calls.callAction.length}, queryHistory×${m.calls.queryHistory.length})`);
  } catch (e) {
    failures.push(`${id}: ${e.message}`);
    console.log(`  FAIL ${id}: ${e.message}`);
  }
}

if (failures.length) {
  console.error(`\nThe smoke test failed for ${failures.length} widget(s):`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(`\nOK: ${ok} widget(s) passed the runtime smoke test.`);
