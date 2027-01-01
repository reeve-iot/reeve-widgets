#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIDGETS = path.join(ROOT, 'widgets');
const SHARED = path.join(ROOT, 'shared');
const requireFile = createRequire(import.meta.url);
const { createMockReeve } = requireFile('@reeve-iot/widget-sdk/testing');

const NEEDS_NEWER_REEVE = 'This widget needs a newer version of Reeve.';
const SETTLE_MS = 10_000;

function makeNode(tag) {
  return {
    tagName: tag, _children: [], _text: '', _listeners: [], style: {}, value: '', disabled: false, parentNode: null,
    get textContent() { return this._text + this._children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._children = []; this._text = String(v); },
    appendChild(c) { c.parentNode = this; this._children.push(c); return c; },
    removeChild(c) { this._children.splice(this._children.indexOf(c), 1); return c; },
    get firstChild() { return this._children[0] || null; },
    addEventListener(type, fn) { this._listeners.push({ type, fn }); },
    setAttribute(k, v) { this['attr_' + k] = v; if (k === 'value') this.value = v; },
    getAttribute(k) { return this['attr_' + k] ?? null; },
  };
}

function makeDocument() {
  const root = makeNode('div');
  return {
    root,
    documentElement: makeNode('html'),
    body: makeNode('body'),
    getElementById: (id) => (id === 'root' ? root : null),
    createElement: makeNode,
    createElementNS: (_ns, tag) => makeNode(tag),
    createTextNode: (text) => ({ textContent: String(text) }),
  };
}

function makeClock() {
  let now = 0;
  let last = 0;
  const timers = new Map();
  return {
    setTimeout: (fn, ms) => { timers.set(++last, { fn, at: now + ms, ms }); return last; },
    clearTimeout: (id) => { timers.delete(id); },
    scheduled: (ms) => [...timers.values()].filter((t) => t.ms === ms).length,
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
        await settle();
      }
      now = end;
    },
  };
}

async function settle() {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve));
}

function readJson(id, name) {
  return JSON.parse(fs.readFileSync(path.join(WIDGETS, id, name), 'utf8'));
}

function runBundle(id, browser) {
  Object.assign(globalThis, browser);
  for (const name of readJson(id, 'reeve-widget.json').bundleFiles) {
    const own = path.join(WIDGETS, id, name);
    const file = fs.existsSync(own) ? own : path.join(SHARED, name);
    delete requireFile.cache[file];
    requireFile(file);
  }
}

function nodes(node) {
  return [node, ...(node._children || []).flatMap(nodes)];
}

async function run(id, { config = {}, devices = [], history, scheme, adapt = (widget) => widget, withoutReeve = false } = {}) {
  const manifest = readJson(id, 'widget.json');
  const mock = createMockReeve({ manifest, config, devices, history });
  const document = makeDocument();
  const clock = makeClock();
  if (scheme) document.documentElement.style.colorScheme = scheme;
  const window = withoutReeve ? {} : { reeve: { connect: async () => adapt(await mock.reeve.connect()) } };
  runBundle(id, { window, document, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  await settle();

  const all = () => [...nodes(document.root), ...nodes(document.body)];
  const text = () => document.root.textContent + document.body.textContent;
  const buttons = () => all().filter((n) => n.tagName === 'button');
  const button = (label, index = 0) => {
    const found = buttons().filter((n) => n.textContent === label || n.getAttribute('aria-label') === label)[index];
    assert.ok(found, `no button "${label}"`);
    return found;
  };
  const slider = (index = 0) => {
    const found = all().filter((n) => n.tagName === 'input')[index];
    assert.ok(found, 'no slider');
    return found;
  };
  const fire = async (node, type) => {
    if (!node.disabled) {
      for (const listener of node._listeners) if (listener.type === type) listener.fn({ target: node });
    }
    await settle();
  };
  return {
    mock, document, clock, text, buttons, button, slider, all,
    shows: (...expected) => {
      for (const part of expected) assert.ok(text().includes(part), `does not show "${part}": ${text()}`);
    },
    hides: (...unexpected) => {
      for (const part of unexpected) assert.ok(!text().includes(part), `still shows "${part}": ${text()}`);
    },
    click: async (label, index) => fire(button(label, index), 'click'),
    slide: async (value, release, index) => {
      const node = slider(index);
      node.value = String(value);
      await fire(node, 'input');
      if (release) {
        await fire(node, release);
        await clock.advance(0);
      }
    },
    changeWhileDisabled: async (value, index) => {
      const node = slider(index);
      assert.equal(node.disabled, true, 'the slider is not disabled');
      node.value = String(value);
      for (const listener of node._listeners) if (listener.type === 'change') listener.fn({ target: node });
      await settle();
    },
    drag: async (value, index) => {
      const node = slider(index);
      if (node.disabled) return;
      node.value = String(value);
      await fire(node, 'input');
      await fire(node, 'change');
    },
    enabledControls: () => [...buttons(), ...all().filter((n) => n.tagName === 'input')].filter((n) => !n.disabled),
    sent: () => mock.commands.map((c) => ({ deviceId: c.deviceId, values: c.values })),
    logged: (part) => assert.ok(mock.logs.some((l) => l.message.includes(part)), `nothing logged about "${part}"`),
    update: async (deviceId, patch) => { mock.update(deviceId, patch); await settle(); },
    remove: async (deviceId) => { mock.remove(deviceId); await settle(); },
    fail: async (deviceId) => { mock.fail(deviceId, 'The device could not be read'); await settle(); },
    disconnect: async () => { mock.disconnect(); await settle(); },
  };
}

const KINDS = { boolean: 'Toggle', number: 'Number', string: 'Enum' };

function device(id, name, values, { readOnly = [], ...rest } = {}) {
  return {
    id,
    name,
    values,
    capabilities: Object.entries(values).map(([key, value]) => ({
      key, kind: KINDS[typeof value], label: key, controllable: !readOnly.includes(key), isCritical: false,
    })),
    ...rest,
  };
}

function writable(target, key, kind) {
  target.capabilities.push({ key, kind, label: key, controllable: true, isCritical: false });
  return target;
}

function held() {
  const pending = [];
  return {
    adapt: (widget) => ({
      ...widget,
      act: (action) => new Promise((resolve, reject) => {
        pending.push({ answer: () => widget.act(action).then(resolve, reject), refuse: (message) => reject(new Error(message)) });
      }),
    }),
    async answer() { for (const command of pending.splice(0)) command.answer(); await settle(); },
    async refuse(message) { for (const command of pending.splice(0)) command.refuse(message); await settle(); },
  };
}
const readyFirst = (widget) => ({
  ...widget,
  watch: (ref, listener) => widget.watch(ref, (snapshot) => { if (snapshot.status !== 'loading') listener(snapshot); }),
});

const light = (id, name, brightness, options) => writable(writable(
  device(id, name, { 'light.isOn': true, 'light.brightness': brightness }, options),
  'light.colorTemperature', 'Number'), 'light.transition', 'Number');

const WIDGET_CASES = {
  'light-group': {
    config: { lights: ['a', 'b'], transition: 1, defaultBrightness: 60 },
    devices: () => [light('a', 'Sofa lamp', 42), light('b', 'Reading lamp', 80)],
    first: ['Sofa lamp', 'Reading lamp', '42%', '80%', '61%', 'All Off'],
    change: { id: 'a', values: { 'light.brightness': 17 }, shows: '17%', gone: '42%' },
    gone: { id: 'a', old: '42%' },
    async command(w) {
      await w.click('Warm');
      assert.deepEqual(w.sent(), [
        { deviceId: 'a', values: { 'light.colorTemperature': 2700 } },
        { deviceId: 'b', values: { 'light.colorTemperature': 2700 } },
      ]);
    },
    move: (w) => w.drag(90),
    moved: (w) => { assert.equal(w.slider().value, '90'); w.shows('90%'); },
    back: (w) => { assert.equal(w.slider().value, '61'); w.shows('61%'); w.hides('90%'); },
    refusedLog: 'light.brightness failed for Sofa lamp',
  },
  'climate-comfort': {
    config: { thermostat: 'a', unit: 'C', step: 0.5, min: 7, max: 30 },
    devices: () => [device('a', 'Hall thermostat', {
      'climate.targetTemperature': 22, 'climate.currentTemperature': 21.5,
      'climate.currentHumidity': 45, 'climate.mode': 'heat',
    })],
    first: ['22.0', '21.5°C', '45%'],
    change: { id: 'a', values: { 'climate.currentTemperature': 19 }, shows: '19.0°C', gone: '21.5°C' },
    gone: { id: 'a', old: '21.5°C' },
    async command(w) {
      await w.click('Cool');
      assert.deepEqual(w.sent(), [{ deviceId: 'a', values: { 'climate.mode': 'cool' } }]);
    },
    move: (w) => w.click('Increase setpoint'),
    moved: (w) => w.shows('22.5'),
    back: (w) => { w.shows('22.0'); w.hides('22.5'); },
    refusedText: 'Could not set temperature: Too warm',
  },
  'media-remote': {
    config: { player: 'a' },
    devices: () => [writable(device('a', 'Kitchen speaker', {
      'mediaplayer.mediaTitle': 'Blue Train', 'mediaplayer.mediaArtist': 'John Coltrane',
      'mediaplayer.state': 'playing', 'mediaplayer.volume': 35,
    }), 'mediaplayer.command', 'Enum')],
    first: ['Blue Train', 'John Coltrane', 'playing', 'Vol 35'],
    change: { id: 'a', values: { 'mediaplayer.mediaTitle': 'Naima' }, shows: 'Naima', gone: 'Blue Train' },
    gone: { id: 'a', old: 'Blue Train' },
    async command(w) {
      await w.click('Play / Pause');
      assert.deepEqual(w.sent(), [{ deviceId: 'a', values: { 'mediaplayer.command': 'pause' } }]);
    },
    move: (w) => w.drag(70),
    moved: (w) => { assert.equal(w.slider().value, '70'); w.shows('Vol 70'); },
    back: (w) => { assert.equal(w.slider().value, '35'); w.shows('Vol 35'); },
    refusedLog: 'volume 70 failed',
  },
  'covers-blinds': {
    config: { covers: ['a'], defaultPosition: 50 },
    devices: () => [writable(device('a', 'Bedroom blind', { 'cover.position': 42 }), 'cover.state', 'Enum')],
    first: ['Bedroom blind', 'Position: 42%'],
    change: { id: 'a', values: { 'cover.position': 13 }, shows: 'Position: 13%', gone: '42%' },
    gone: { id: 'a', old: '42%' },
    async command(w) {
      await w.click('Close');
      assert.deepEqual(w.sent(), [{ deviceId: 'a', values: { 'cover.state': 'close' } }]);
    },
    move: (w) => w.drag(90),
    moved: (w) => assert.equal(w.slider().value, '90'),
    back: (w) => assert.equal(w.slider().value, '42'),
    refusedLog: 'cover.position 90 failed for Bedroom blind',
  },
  'energy-monitor': {
    config: { meter: 'a', extraMeters: ['b'], showSparkline: false, unit: 'W', warnAboveWatts: 2500 },
    devices: () => [
      device('a', 'House meter', { 'sensor.power': 120, 'sensor.voltage': 230, 'sensor.current': 0.52 }),
      device('b', 'Server plug', { 'outlet.power.power': 80 }),
    ],
    first: ['200', '230 V', '0.52 A'],
    change: { id: 'b', values: { 'outlet.power.power': 90 }, shows: '210', gone: '200' },
    gone: { id: 'b', old: '200' },
  },
  'safety-board': {
    config: { alarmPanel: 'p', sensors: ['a'] },
    devices: () => [
      device('p', 'Alarm', { 'alarmcontrolpanel.state': 'disarmed' }),
      device('a', 'Hall sensor', {
        'lock.lockState': 'locked', 'sensor.contactOpen': false, 'sensor.occupancyDetected': false,
        'smokecodetector.smokeDetected': false, 'sensor.leakDetected': false, 'sensor.co2': 800,
      }),
    ],
    first: ['Disarmed', 'Locked', 'Closed', 'Clear', 'Dry', '800 ppm', 'No sensor'],
    change: { id: 'a', values: { 'smokecodetector.smokeDetected': true }, shows: 'Smoke! · Hall sensor' },
    gone: { id: 'a', old: '800 ppm' },
    async command(w) {
      await w.click('Arm Away');
      assert.deepEqual(w.sent(), [], 'an alarm command on the first tap');
      await w.click('Confirm Arm away?');
      assert.deepEqual(w.sent(), [{ deviceId: 'p', values: { 'alarmcontrolpanel.state': 'armed_away' } }]);
    },
    async move(w) { await w.click('Arm Away'); await w.click('Confirm Arm away?'); },
    refusedText: 'Action denied: Too warm',
  },
};

function start(id, options = {}) {
  const spec = WIDGET_CASES[id];
  return run(id, { config: spec.config, devices: spec.devices(), ...options });
}

const CHECKS = {
  'no window.reeve': async (id) => {
    const w = await start(id, { withoutReeve: true });
    assert.equal(w.text(), NEEDS_NEWER_REEVE);
  },
  'leaves the colour scheme and the background to Reeve': async (id, spec) => {
    for (const scheme of ['light', 'dark']) {
      for (const withoutReeve of [false, true]) {
        const w = await start(id, { scheme, withoutReeve });
        w.shows(...(withoutReeve ? [NEEDS_NEWER_REEVE] : spec.first));
        assert.equal(w.document.documentElement.style.colorScheme, scheme, 'the widget overwrote the colour scheme');
        const background = w.document.root.style.background;
        assert.ok(!background || background.endsWith(', transparent)'), `hides the card behind the widget: ${background}`);
      }
    }
  },
  'nothing bound': async (id) => {
    const w = await run(id);
    w.shows('Configure this widget');
    assert.ok(w.mock.logs.length, 'nothing was logged');
  },
  'first values': async (id, spec) => (await start(id)).shows(...spec.first),
  'first snapshot already ready': async (id, spec) => (await start(id, { adapt: readyFirst })).shows(...spec.first),
  'a change': async (id, spec) => {
    const w = await start(id);
    await w.update(spec.change.id, { values: spec.change.values });
    w.shows(spec.change.shows);
    if (spec.change.gone) w.hides(spec.change.gone);
  },
  'a command': async (id, spec) => {
    await spec.command(await start(id));
  },
  'a refused command': async (id, spec) => {
    const w = await start(id);
    w.mock.failCommands('Too warm');
    await spec.move(w);
    spec.back?.(w);
    if (spec.refusedText) w.shows(spec.refusedText);
    if (spec.refusedLog) w.logged(spec.refusedLog);
  },
  'a command without a new value': async (id, spec) => {
    const w = await start(id);
    await spec.move(w);
    spec.moved(w);
    await w.clock.advance(SETTLE_MS - 1);
    spec.moved(w);
    await w.clock.advance(1);
    spec.back(w);
  },
  'a command that waits for its answer': async (id, spec) => {
    const act = held();
    const w = await start(id, { adapt: act.adapt });
    await spec.move(w);
    await w.clock.advance(SETTLE_MS * 6);
    spec.moved(w);
    await act.answer();
    await w.clock.advance(SETTLE_MS - 1);
    spec.moved(w);
    await w.clock.advance(1);
    spec.back(w);
  },
  'a command refused after a long wait': async (id, spec) => {
    const act = held();
    const w = await start(id, { adapt: act.adapt });
    await spec.move(w);
    await w.clock.advance(SETTLE_MS * 6);
    spec.moved(w);
    await act.refuse('Not sent');
    spec.back(w);
  },
  'an offline device': async (id, spec) => {
    const w = await start(id);
    await w.update(spec.gone.id, { availability: 'Offline' });
    w.shows('Offline');
    w.hides(spec.gone.old);
  },
  'a silent device': async (id, spec) => {
    const w = await start(id);
    await w.update(spec.gone.id, { silent: true });
    w.shows('Not reporting');
    w.hides(spec.gone.old);
  },
  'a missing device': async (id, spec) => {
    const w = await start(id);
    await w.remove(spec.gone.id);
    w.shows('Not found');
    w.hides(spec.gone.old);
  },
  'deleted devices leave no live control': async (id, spec) => {
    const w = await start(id);
    for (const { id: deviceId } of spec.devices()) await w.remove(deviceId);
    w.shows('Not found');
    w.hides(spec.gone.old);
    assert.equal(w.enabledControls().length, 0, 'a control is enabled for a deleted device');
  },
  'a failed device': async (id, spec) => {
    const w = await start(id);
    await w.fail(spec.gone.id);
    w.shows('Failed to load');
    w.hides(spec.gone.old);
    w.logged('The device could not be read');
  },
  'a lost connection': async (id, spec) => {
    const w = await start(id);
    await w.disconnect();
    w.shows('No connection');
    w.hides(spec.gone.old);
    assert.equal(w.enabledControls().length, 0, 'a control is enabled without a connection');
  },
  'offline devices take no command': async (id, spec) => {
    const w = await start(id);
    for (const { id: deviceId } of spec.devices()) await w.update(deviceId, { availability: 'Offline' });
    assert.equal(w.enabledControls().length, 0, 'a control is enabled for an offline device');
  },
  'a viewer who may not control': async (id, spec) => {
    const w = await start(id);
    for (const { id: deviceId } of spec.devices()) await w.update(deviceId, { canControl: false });
    assert.equal(w.enabledControls().length, 0, 'a control is enabled for a viewer who may not control');
  },
};

const NEEDS = {
  'a command': 'command',
  'a refused command': 'move',
  'a command without a new value': 'back',
  'a command that waits for its answer': 'back',
  'a command refused after a long wait': 'back',
};

function counting() {
  const calls = [];
  return { calls, adapt: (widget) => ({ ...widget, act: (action) => { calls.push(action); return widget.act(action); } }) };
}

function followsAfterRelease(id, { key, reported, shown }) {
  return async () => {
    for (const release of ['pointerup', 'pointercancel', 'blur']) {
      const w = await start(id);
      const before = w.slider().value;
      await w.slide(before, undefined);
      await w.update('a', { values: { [key]: reported } });
      assert.equal(w.slider().value, before, 'the slider moved under the finger');
      await w.slide(before, release);
      assert.equal(w.slider().value, shown, `the slider stayed frozen after ${release}`);
      assert.deepEqual(w.sent(), []);
    }
  };
}

function ignoresChangeWhenDisabled(id) {
  return async () => {
    const w = await start(id);
    await w.slide(90, undefined);
    for (const { id: deviceId } of WIDGET_CASES[id].devices()) await w.update(deviceId, { availability: 'Offline' });
    await w.changeWhileDisabled(90);
    assert.deepEqual(w.sent(), []);
    assert.notEqual(w.slider().value, '90');
  };
}

function contrast(a, b) {
  const luminance = (hex) => {
    const digits = hex.length === 4 ? [...hex.slice(1)].map((d) => d + d) : hex.slice(1).match(/../g);
    const [r, g, bl] = digits.map((d) => Number.parseInt(d, 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const inScheme = (colour, scheme) => {
  const pair = colour.match(/^light-dark\((#\w+), (#\w+)\)$/);
  return pair ? pair[scheme === 'light' ? 1 : 2] : colour;
};

const EXTRA = {
  'light-group': {
    'follows the lights again after a drag that ends where it began':
      followsAfterRelease('light-group', { key: 'light.brightness', reported: 20, shown: '50' }),
    'ignores the change of a disabled slider': ignoresChangeWhenDisabled('light-group'),
    'keeps each light within its own brightness range': async () => {
      const ranged = (id, min, max) => {
        const lamp = light(id, id, 50);
        Object.assign(lamp.capabilities.find((c) => c.key === 'light.brightness'), { min, max });
        return lamp;
      };
      const w = await run('light-group', { config: { lights: ['a', 'b'] }, devices: [ranged('a', 10, 100), ranged('b', 0, 60)] });
      await w.drag(90);
      await w.drag(2);
      assert.deepEqual(w.sent().map((c) => [c.deviceId, c.values['light.brightness']]), [['a', 90], ['b', 60], ['a', 10], ['b', 2]]);
    },
    'sends one brightness command per light, with a fade only where the light has one': async () => {
      const plain = device('b', 'Plain lamp', { 'light.isOn': true, 'light.brightness': 80 });
      const { calls, adapt } = counting();
      const w = await run('light-group', {
        config: { lights: ['a', 'b'], transition: 2 }, devices: [light('a', 'Sofa lamp', 42), plain], adapt,
      });
      await w.drag(30);
      assert.equal(calls.length, 2);
      assert.deepEqual(w.sent(), [
        { deviceId: 'a', values: { 'light.brightness': 30, 'light.transition': 2 } },
        { deviceId: 'b', values: { 'light.brightness': 30 } },
      ]);
    },
    'asks once for a critical light and sends nothing after a decline': async () => {
      const lamp = light('a', 'Boiler room', 42);
      for (const capability of lamp.capabilities) capability.isCritical = true;
      const { calls, adapt } = counting();
      const w = await run('light-group', { config: { lights: ['a'] }, devices: [lamp], adapt });
      w.mock.confirmCritical = false;
      await w.drag(90);
      assert.equal(calls.length, 1);
      assert.deepEqual(w.sent(), []);
      assert.equal(w.slider().value, '42');
      w.hides('90%');
    },
    'moves the slider and its percentage with what the lights report': async () => {
      const w = await start('light-group');
      await w.update('a', { values: { 'light.brightness': 20 } });
      assert.equal(w.slider().value, '50');
      w.shows('50%');
      await w.drag(90);
      await w.update('a', { values: { 'light.brightness': 90 } });
      await w.update('b', { values: { 'light.brightness': 90 } });
      await w.clock.advance(SETTLE_MS);
      assert.equal(w.slider().value, '90');
    },
    'disables what no light can do': async () => {
      const w = await run('light-group', {
        config: { lights: ['a'] }, devices: [device('a', 'Relay', { 'light.isOn': true })],
      });
      assert.deepEqual(w.enabledControls().map((n) => n.textContent), ['All Off']);
    },
    'leaves an offline light out of a command': async () => {
      const w = await start('light-group');
      await w.update('a', { availability: 'Offline' });
      await w.click('All Off');
      assert.deepEqual(w.sent(), [{ deviceId: 'b', values: { 'light.isOn': false } }]);
    },
  },
  'climate-comfort': {
    'loses no step to the report of an earlier press': async () => {
      const w = await start('climate-comfort');
      const report = (value) => w.update('a', { values: { 'climate.targetTemperature': value } });
      await w.click('Increase setpoint');
      await w.click('Increase setpoint');
      await report(22.5);
      w.shows('23.0');
      await w.click('Increase setpoint');
      w.shows('23.5');
      await report(18);
      w.shows('18.0');
    },
    'keeps a step back to the reported value while the first step is on the way': async () => {
      const w = await start('climate-comfort');
      const report = (value) => w.update('a', { values: { 'climate.targetTemperature': value } });
      await w.click('Increase setpoint');
      await w.click('Decrease setpoint');
      await report(22.5);
      w.shows('22.0');
      w.hides('22.5');
    },
    'keeps the active "Off" readable in both colour schemes': async () => {
      const w = await start('climate-comfort');
      await w.click('Off');
      const { background, color } = w.button('Off').style;
      for (const scheme of ['light', 'dark']) {
        const ratio = contrast(inScheme(color, scheme), inScheme(background, scheme));
        assert.ok(ratio >= 4.5, `contrast ${ratio.toFixed(2)} in ${scheme}`);
      }
    },
    'disables what the thermostat cannot do': async () => {
      const thermostat = device('a', 'Hall', { 'climate.targetTemperature': 22, 'climate.mode': 'heat' },
        { readOnly: ['climate.targetTemperature'] });
      thermostat.capabilities[1].allowedTokens = ['heat', 'system_off'];
      const w = await run('climate-comfort', { config: { thermostat: 'a' }, devices: [thermostat] });
      assert.deepEqual(w.enabledControls().map((n) => n.textContent), ['Heat', 'Off']);
    },
    'shows the setpoint that the thermostat reports, also beyond the limits of the card': async () => {
      const w = await run('climate-comfort', {
        config: { thermostat: 'a', max: 30 }, devices: [device('a', 'Hall', { 'climate.targetTemperature': 35 })],
      });
      w.shows('35.0');
      assert.equal(w.button('Increase setpoint').disabled, true);
    },
    'puts a refused mode back': async () => {
      const w = await start('climate-comfort');
      w.mock.failCommands('Not now');
      await w.click('Cool');
      assert.equal(w.button('Cool').style.color, 'CanvasText');
      assert.equal(w.button('Heat').style.color, '#fff');
      w.shows('Could not change mode: Not now');
    },
    'shows no value for a capability that has not reported': async () => {
      const w = await start('climate-comfort');
      await w.update('a', { values: { 'climate.currentTemperature': undefined, 'climate.targetTemperature': undefined } });
      w.hides('21.5', '22.0');
    },
  },
  'media-remote': {
    'follows the player again after a drag that ends where it began':
      followsAfterRelease('media-remote', { key: 'mediaplayer.volume', reported: 20, shown: '20' }),
    'ignores the change of a disabled slider': ignoresChangeWhenDisabled('media-remote'),
    'loses no volume step to the report of an earlier press': async () => {
      const w = await start('media-remote');
      await w.click('Volume up');
      await w.click('Volume up');
      await w.update('a', { values: { 'mediaplayer.volume': 40 } });
      w.shows('Vol 45');
      await w.click('Volume up');
      w.shows('Vol 50');
      await w.update('a', { values: { 'mediaplayer.volume': 12 } });
      w.shows('Vol 12');
    },
    'disables what the player cannot do': async () => {
      const w = await run('media-remote', {
        config: { player: 'a' }, devices: [device('a', 'Radio', { 'mediaplayer.state': 'playing', 'mediaplayer.volume': 35 })],
      });
      for (const label of ['Previous', 'Play / Pause', 'Next']) assert.equal(w.button(label).disabled, true, label);
      assert.equal(w.slider().disabled, false);
    },
    'disables only the commands that the player does not take': async () => {
      const radio = writable(device('a', 'Radio', { 'mediaplayer.state': 'playing' }), 'mediaplayer.command', 'Enum');
      radio.capabilities.at(-1).allowedTokens = ['play', 'pause'];
      const w = await run('media-remote', { config: { player: 'a' }, devices: [radio] });
      assert.deepEqual(w.enabledControls().map((n) => n.getAttribute('aria-label')), ['Play / Pause']);
    },
    'claims no state and no volume that were not reported': async () => {
      const w = await start('media-remote');
      await w.update('a', { values: { 'mediaplayer.state': undefined, 'mediaplayer.volume': undefined, 'mediaplayer.mediaTitle': undefined } });
      w.shows('unknown', 'Vol —');
      w.hides('idle', 'Nothing playing');
    },
  },
  'covers-blinds': {
    'follows the cover again after a drag that ends where it began':
      followsAfterRelease('covers-blinds', { key: 'cover.position', reported: 20, shown: '20' }),
    'ignores the change of a disabled slider': ignoresChangeWhenDisabled('covers-blinds'),
    'disables what the cover cannot do': async () => {
      const w = await run('covers-blinds', {
        config: { covers: ['a'] }, devices: [device('a', 'Awning', { 'cover.position': 42 })],
      });
      assert.deepEqual(w.enabledControls().map((n) => n.tagName), ['input']);
      const relay = writable(device('a', 'Gate', {}), 'cover.state', 'Enum');
      relay.capabilities.at(-1).allowedTokens = ['open', 'close'];
      const other = await run('covers-blinds', { config: { covers: ['a'] }, devices: [relay] });
      assert.deepEqual(other.enabledControls().map((n) => n.textContent), ['Open', 'Close']);
    },
  },
  'safety-board': {
    'never reads a faulty or worn out detector as clear': async () => {
      for (const [detector, clear, tiles] of [
        ['smokecodetector', { 'smokecodetector.smokeDetected': false, 'smokecodetector.coDetected': false }, 2],
        ['gasdetector', { 'gasdetector.gasDetected': false }, 1],
      ]) {
        for (const [key, label] of [['faultDetected', 'Fault'], ['endOfLife', 'End of life']]) {
          const w = await run('safety-board', {
            config: { sensors: ['a'] }, devices: [device('a', 'Attic', { ...clear, [`${detector}.${key}`]: true })],
          });
          assert.equal(w.text().split(`${label} · Attic`).length - 1, tiles, `${detector}.${key}: ${w.text()}`);
          w.hides('Clear');
        }
      }
    },
    'shows an alarm over the fault of another detector': async () => {
      const smoke = (id, name, values) => device(id, name, { 'smokecodetector.smokeDetected': false, ...values });
      const w = await run('safety-board', {
        config: { sensors: ['a', 'b'] },
        devices: [smoke('a', 'Attic', { 'smokecodetector.faultDetected': true }), smoke('b', 'Hall', { 'smokecodetector.smokeDetected': true })],
      });
      w.shows('Smoke! · Hall');
    },
    'names a silent sensor beside an informational reading': async () => {
      const air = (id, name, ppm) => device(id, name, { 'sensor.co2': ppm, 'sensor.occupancyDetected': true });
      const w = await run('safety-board', { config: { sensors: ['a', 'b'] }, devices: [air('a', 'Office', 1200), air('b', 'Bedroom', 500)] });
      await w.update('b', { silent: true });
      w.shows('1200 ppm · Office, Not reporting · Bedroom', 'Occupied · Office, Not reporting · Bedroom');
    },
    'disables what the panel cannot do': async () => {
      const panel = device('p', 'Alarm', { 'alarmcontrolpanel.state': 'disarmed' });
      panel.capabilities[0].allowedTokens = ['disarmed', 'armed_away'];
      const w = await run('safety-board', { config: { alarmPanel: 'p' }, devices: [panel] });
      assert.deepEqual(w.enabledControls().map((n) => n.textContent), ['Arm Away', 'Disarm']);
    },
    'shows a deleted panel as missing, without its last state': async () => {
      const w = await run('safety-board', {
        config: { alarmPanel: 'p' }, devices: [device('p', 'Alarm', { 'alarmcontrolpanel.state': 'armed_home' })],
      });
      await w.remove('p');
      w.shows('Not found');
      w.hides('Armed home');
      assert.equal(w.enabledControls().length, 0);
    },
    'never reads as clear without a value': async () => {
      const w = await start('safety-board');
      await w.update('a', { values: {
        'smokecodetector.smokeDetected': undefined, 'sensor.leakDetected': undefined, 'sensor.occupancyDetected': undefined,
      } });
      w.shows('No value · Hall sensor');
      w.hides('Clear', 'Dry');
    },
    'never reads as clear while one sensor cannot be trusted': async () => {
      const sensor = (id, name) => device(id, name, { 'smokecodetector.smokeDetected': false });
      for (const [patch, shown] of [
        [{ availability: 'Offline' }, 'Offline · Attic'],
        [{ availability: 'Unknown' }, 'Status unknown · Attic'],
        [{ silent: true }, 'Not reporting · Attic'],
      ]) {
        const w = await run('safety-board', { config: { sensors: ['a', 'b'] }, devices: [sensor('a', 'Attic'), sensor('b', 'Hall')] });
        w.shows('Clear');
        await w.update('a', patch);
        w.shows(shown);
        w.hides('Clear');
      }
    },
    'never reads as clear with a sensor that was never found': async () => {
      const w = await run('safety-board', {
        config: { sensors: ['gone', 'b'] },
        devices: [device('b', 'Hall', { 'smokecodetector.smokeDetected': false })],
      });
      w.shows('A bound sensor: Not found. Check the widget settings.', 'Unknown');
      w.hides('Clear');
    },
    'places a device that was offline at load by its type': async () => {
      const bare = (type, options) => ({ id: 'x', name: 'Spare', type, values: {}, capabilities: [], availability: 'Offline', ...options });
      const healthy = () => device('a', 'Hall', {
        'lock.lockState': 'locked', 'sensor.contactOpen': false, 'sensor.occupancyDetected': false,
        'smokecodetector.smokeDetected': false, 'smokecodetector.coDetected': false,
        'gasdetector.gasDetected': false, 'sensor.leakDetected': false, 'sensor.co2': 800,
      });
      const tiles = ['Door lock', 'Door contact', 'Presence', 'Smoke', 'CO', 'Gas', 'Leak', 'CO₂'];
      for (const [type, touched] of [
        ['Lock', ['Door lock']],
        ['SmokeCoDetector', ['Smoke', 'CO']],
        ['GasDetector', ['Gas']],
        ['Sensor', ['Door contact', 'Presence', 'Gas', 'Leak', 'CO₂']],
        ['AlarmControlPanel', []],
      ]) {
        const w = await run('safety-board', { config: { sensors: ['a', 'x'] }, devices: [healthy(), bare(type)] });
        const named = tiles.filter((tile) => w.all().some((n) => n.textContent === `${tile}Offline · Spare`));
        assert.deepEqual(named, touched, `${type}: ${w.text()}`);
        assert.equal(w.text().split('Offline · Spare').length - 1, touched.length, w.text());
        w.hides('Unknown', 'Check the widget settings');
      }
    },
    'asks for the settings only when a device is missing': async () => {
      const unplaceable = { id: 'x', name: 'Spare', values: {}, capabilities: [] };
      for (const [patch, shown] of [[{ availability: 'Offline' }, 'Spare: Offline'], [{ silent: true }, 'Spare: Not reporting']]) {
        const w = await run('safety-board', { config: { sensors: ['x'] }, devices: [{ ...unplaceable, ...patch }] });
        w.shows(shown, 'Unknown');
        w.hides('Check the widget settings');
      }
      const both = await run('safety-board', {
        config: { sensors: ['gone', 'x'] }, devices: [{ ...unplaceable, availability: 'Offline' }],
      });
      both.shows('Spare: Offline · A bound sensor: Not found. Check the widget settings.');
    },
    'keeps an alert that another sensor does not share': async () => {
      const sensor = (id, name, smoke) => device(id, name, { 'smokecodetector.smokeDetected': smoke });
      const w = await run('safety-board', { config: { sensors: ['a', 'b'] }, devices: [sensor('a', 'Attic', true), sensor('b', 'Hall', false)] });
      w.shows('Smoke! · Attic');
      await w.update('a', { availability: 'Offline' });
      w.shows('Smoke! (last known) · Attic');
      await w.update('a', { availability: 'Online', values: { 'smokecodetector.smokeDetected': false } });
      w.shows('Clear');
      w.hides('Smoke!');
    },
    'keeps the lock tile off "Locked" while one lock is unknown': async () => {
      const lock = (id, state) => device(id, id, { 'lock.lockState': state });
      const w = await run('safety-board', { config: { sensors: ['a', 'b'] }, devices: [lock('a', 'locked'), lock('b', 'unknown')] });
      w.hides('Locked');
    },
    'names the monitored room, never its id': async () => {
      const w = await run('safety-board', {
        config: { sensors: ['a'], area: 'room-1' },
        devices: [device('a', 'Hall', { 'sensor.leakDetected': false }, { roomId: 'room-1', roomName: 'Hallway' })],
      });
      w.shows('Monitoring: Hallway');
      w.hides('room-1');
    },
  },
};

async function energyHistory({ step, energy, liveEnergy = true, rejectPower = false }) {
  const DAY = 24 * 3600 * 1000;
  const HOUR = 3600 * 1000;
  const now = Date.now();
  const counter = energy === 'baseline'
    ? [[now - 9 * DAY, 41000], [now - DAY - 3 * HOUR, 49700], [now - DAY - 10 * 60 * 1000, 50000], [now - HOUR, 52300]]
    : [[now - 9 * DAY, 41000], [now - 20 * HOUR, 50500], [now - HOUR, 52300]];
  const state = { rejectEnergy: false };
  const queries = [];
  const history = ({ key, range }) => {
    queries.push({ key, range });
    if (key.endsWith('.energy') ? state.rejectEnergy : rejectPower) throw new Error('History is not available');
    const rows = [];
    if (key === 'sensor.power') for (let t = now - DAY + step / 2; t <= now; t += step) rows.push([t, 100 + (rows.length % 7)]);
    if (key === 'sensor.energy') rows.push(...counter);
    const from = Date.parse(range.fromUtc);
    const to = Date.parse(range.toUtc);
    const telemetry = rows.filter(([t]) => t >= from && t <= to).slice(-range.limit).map(([t, v]) => ({
      recordedAtUtc: new Date(t).toISOString(), metricName: key, numericValue: v,
    }));
    return { fromUtc: range.fromUtc, toUtc: range.toUtc, telemetry, stateEvents: [] };
  };
  const values = { 'sensor.power': 100, ...(liveEnergy ? { 'sensor.energy': 52400 } : {}) };
  const w = await run('energy-monitor', {
    config: { meter: 'a', showSparkline: true }, devices: [device('a', 'House meter', values)], history,
  });
  await w.update('a', { values: { 'sensor.power': 101 } });

  for (const { key, range } of queries) {
    const from = Date.parse(range.fromUtc);
    const to = Date.parse(range.toUtc);
    if (key.endsWith('.energy')) {
      const near = (t, want) => t >= want && t - want < 5000;
      assert.ok(range.limit === 1 && near(from, now - 8 * DAY) && near(to, now - DAY),
        `${key} history asked for ${JSON.stringify(range)}, not the newest sample between 24 hours and 8 days old`);
    } else {
      assert.ok(range.limit === 1000 && to - from === DAY, `${key} history asked for ${JSON.stringify(range)}`);
    }
  }
  const count = (key) => queries.filter((q) => q.key === key).length;
  assert.deepEqual(
    ['sensor.power', 'outlet.power.power', 'sensor.energy', 'outlet.power.energy'].map(count),
    [1, 1, liveEnergy ? 1 : 0, 0], 'history requests per key');
  const stroke = w.all().find((n) => n.getAttribute && n.getAttribute('stroke'));
  const points = stroke ? stroke.getAttribute('d').match(/[ML]/g).length : 0;
  const refresh = async () => {
    state.rejectEnergy = true;
    assert.equal(w.clock.scheduled(15 * 60 * 1000), 1, 'one refresh of the energy baseline');
    await w.clock.advance(15 * 60 * 1000);
    assert.equal(count('sensor.energy'), 2);
  };
  return { ...w, points, refresh };
}

EXTRA['energy-monitor'] = {
  'sums the meters that read and names the ones it left out': async () => {
    const w = await run('energy-monitor', {
      config: { meter: 'a', extraMeters: ['b'], showSparkline: false, warnAboveWatts: 100 },
      devices: WIDGET_CASES['energy-monitor'].devices(),
    });
    await w.update('b', { availability: 'Offline' });
    w.shows('120', 'without Server plug (Offline)', 'High draw');
  },
  'shows no total of the other meters when the main meter is gone': async () => {
    const w = await run('energy-monitor', {
      config: { meter: 'a', extraMeters: ['b'], showSparkline: true },
      devices: WIDGET_CASES['energy-monitor'].devices(),
    });
    await w.remove('a');
    w.shows('House meter: Not found', '—');
    w.hides('80', '120', '200', '230 V');
    assert.equal(w.all().find((n) => n.style.minHeight === '40px').style.display, 'none');
  },
  'leaves out an extra meter that has no reading': async () => {
    const w = await start('energy-monitor');
    await w.update('b', { values: { 'outlet.power.power': undefined } });
    w.shows('120', 'without Server plug (No reading)');
    w.hides('200');
  },
  'draws a full day and shows the energy of the last 24 hours': async () => {
    const full = await energyHistory({ step: 120_000, energy: 'baseline' });
    assert.equal(full.points, 48);
    full.shows('Last 24h · averaged', '2.40 kWhLast 24h');
    await full.refresh();
    full.shows('2.40 kWhLast 24h');
  },
  'states the span that its samples cover': async () => {
    const short = await energyHistory({ step: 10_000, energy: 'none' });
    assert.equal(short.points, 48);
    short.shows('Last 2h · averaged', '—Last 24h');
    short.hides('kWh');
  },
  'shows no energy for a silent counter': async () => {
    const silent = await energyHistory({ step: 120_000, energy: 'baseline', liveEnergy: false });
    silent.shows('—Last 24h');
    silent.hides('kWh');
  },
  'says that the history is unavailable': async () => {
    const rejected = await energyHistory({ step: 120_000, energy: 'baseline', rejectPower: true });
    rejected.shows('History unavailable');
    rejected.hides('No power history yet');
  },
};

const failures = [];
const widgets = fs.readdirSync(WIDGETS).sort();

for (const id of widgets) {
  const spec = WIDGET_CASES[id];
  if (!spec) {
    failures.push(`${id}: the smoke test has no case for this widget`);
    continue;
  }
  const checks = [
    ...Object.entries(CHECKS)
      .filter(([name]) => !NEEDS[name] || spec[NEEDS[name]])
      .map(([name, check]) => [name, () => check(id, spec)]),
    ...Object.entries(EXTRA[id] ?? {}),
  ];
  const before = failures.length;
  for (const [name, check] of checks) {
    try {
      await check();
    } catch (e) {
      failures.push(`${id}, ${name}: ${e.message}`);
    }
  }
  console.log(failures.length === before ? `  ok  ${id}  (${checks.length} checks)` : `  FAIL ${id}`);
}

if (failures.length) {
  console.error(`\nThe smoke test failed ${failures.length} time(s):`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log(`\nOK: ${widgets.length} widget(s) passed the runtime smoke test.`);
