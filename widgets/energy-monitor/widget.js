(function () {
  'use strict';
  var sdk = window.ReeveWidgetSDK;
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = '#1a1a1a';

  var MUTED = '#6b7280';
  var ACCENT = '#2563eb';
  var AMBER = '#b45309';

  sdk.onConfig(function (config) {
    config = config || {};

    var meterId = config.meter;
    var extra = Array.isArray(config.extraMeters) ? config.extraMeters : [];

    var unit = (config.unit === 'kW') ? 'kW' : 'W';
    var showSparkline = config.showSparkline !== false;

    var headerLabel = (typeof config.label === 'string' && config.label.trim())
      ? config.label.trim()
      : 'Whole-home power';
    var warnAbove = num(config.warnAboveWatts);
    if (warnAbove == null) warnAbove = 2500;

    if (!meterId || typeof meterId !== 'string') {
      root.appendChild(el('div', { style: {
        padding: '16px', border: '1px dashed #cbd5e1', borderRadius: '8px',
        color: MUTED, textAlign: 'center', background: '#f8fafc'
      }}, [
        el('div', { style: { fontWeight: '600', marginBottom: '4px', color: '#334155' },
          text: 'Live Energy Monitor' }),
        el('div', { text: 'Configure this widget — bind a power meter device.' })
      ]));
      sdk.log('info', 'energy-monitor: unbound (no meter), showing config hint');
      return;
    }

    var powerByMeter = {};
    powerByMeter[meterId] = null;
    extra.forEach(function (id) { if (id) powerByMeter[id] = null; });

    var wrap = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } });

    wrap.appendChild(el('div', { style: {
      fontSize: '11px', letterSpacing: '.06em', textTransform: 'uppercase',
      color: MUTED, fontWeight: '600'
    }, text: headerLabel }));

    var valueText = el('span', { style: { fontSize: '40px', fontWeight: '700', lineHeight: '1', color: '#0f172a' }, text: '—' });
    var unitText = el('span', { style: { fontSize: '16px', fontWeight: '600', color: MUTED, marginLeft: '6px' }, text: unit });
    var headline = el('div', { style: { display: 'flex', alignItems: 'baseline' } }, [valueText, unitText]);
    wrap.appendChild(headline);

    var warnNote = el('div', { style: {
      fontSize: '12px', fontWeight: '600', color: AMBER, display: 'none'
    }, text: '' });
    wrap.appendChild(warnNote);

    var sparkSlot = el('div', { style: { minHeight: showSparkline ? '40px' : '0' } });
    if (showSparkline) wrap.appendChild(sparkSlot);

    function stat(label) {
      var v = el('div', { style: { fontSize: '15px', fontWeight: '600', color: '#0f172a' }, text: '—' });
      var l = el('div', { style: { fontSize: '11px', color: MUTED, marginTop: '2px' }, text: label });
      var cell = el('div', { style: { flex: '1 1 0', minWidth: '0' } }, [v, l]);
      return { cell: cell, value: v, label: l };
    }
    var sV = stat('Voltage');
    var sA = stat('Current');
    var sKwh = stat('Last 24h');
    var statRow = el('div', { style: {
      display: 'flex', gap: '12px', paddingTop: '8px', borderTop: '1px solid #eef2f7'
    } }, [sV.cell, sA.cell, sKwh.cell]);
    wrap.appendChild(statRow);

    root.appendChild(wrap);

    function renderHeadline() {
      var total = 0, any = false;
      Object.keys(powerByMeter).forEach(function (id) {
        var w = powerByMeter[id];
        if (typeof w === 'number') { total += w; any = true; }
      });
      if (!any) { valueText.textContent = '—'; return; }

      var display = (unit === 'kW') ? total / 1000 : total;
      var dp = (unit === 'kW') ? 2 : 0;
      valueText.textContent = fmt(display, dp);

      var hot = total > warnAbove;
      valueText.style.color = hot ? AMBER : '#0f172a';
      if (hot) {
        warnNote.style.display = 'block';
        warnNote.textContent = 'High draw — above ' + fmt(warnAbove, 0) + ' W';
      } else {
        warnNote.style.display = 'none';
      }
    }

    function subscribePower(id) {
      function onPower(value) {
        var w = num(value);
        if (w == null) return;
        powerByMeter[id] = w;
        renderHeadline();
      }
      sdk.subscribe(id, 'sensor.power', onPower);
      sdk.subscribe(id, 'outlet.power.power', onPower);
    }

    subscribePower(meterId);
    extra.forEach(function (id) {
      if (!id || typeof id !== 'string') return;
      subscribePower(id);
    });

    function subscribeStat(canonicalKeys, cell, dp, suffix, scale) {
      function onValue(value) {
        var v = num(value);
        if (v == null) return;
        cell.value.textContent = fmt(v * (scale || 1), dp) + suffix;
      }
      canonicalKeys.forEach(function (k) { sdk.subscribe(meterId, k, onValue); });
    }
    subscribeStat(['sensor.voltage', 'outlet.power.voltage'], sV, 0, ' V');
    subscribeStat(['sensor.current', 'outlet.power.current'], sA, 2, ' A');
    var ENERGY_KEYS = ['sensor.energy', 'outlet.power.energy'];
    var POWER_KEYS = ['sensor.power', 'outlet.power.power'];
    var DAY_MS = 24 * 3600 * 1000;
    var HISTORY_LIMIT = 1000;
    var SPARK_BUCKETS = 48;
    var BASELINE_LOOKBACK_MS = 8 * DAY_MS;
    var BASELINE_REFRESH_MS = 15 * 60 * 1000;
    var counterNow = {};
    var counterBefore = {};

    function spanLabel(startMs, toMs) {
      var ms = toMs - startMs;
      if (ms >= DAY_MS) return 'Last 24h';
      var hours = Math.floor(ms / 3600000);
      if (hours >= 1) return 'Last ' + hours + 'h';
      var minutes = Math.floor(ms / 60000);
      if (minutes >= 1) return 'Last ' + minutes + ' min';
      return 'Last minute';
    }

    function readSamples(res, fromMs, toMs) {
      var raw = (res && Array.isArray(res.telemetry)) ? res.telemetry : [];
      var samples = [];
      for (var i = 0; i < raw.length; i++) {
        var v = raw[i] ? num(raw[i].numericValue) : null;
        var at = raw[i] ? new Date(raw[i].recordedAtUtc).getTime() : NaN;
        if (v == null || !isFinite(at) || at < fromMs || at > toMs) continue;
        samples.push({ at: at, v: v });
      }
      return samples;
    }

    function dayHistory(key) {
      var toMs = Date.now();
      var fromMs = toMs - DAY_MS;
      return sdk.queryHistory(meterId, key, {
        fromUtc: new Date(fromMs).toISOString(), toUtc: new Date(toMs).toISOString(), limit: HISTORY_LIMIT
      }).then(function (res) {
        var samples = readSamples(res, fromMs, toMs);
        var oldestMs = toMs;
        for (var i = 0; i < samples.length; i++) if (samples[i].at < oldestMs) oldestMs = samples[i].at;
        var startMs = (oldestMs - fromMs < DAY_MS / SPARK_BUCKETS) ? fromMs : oldestMs;
        return { failed: false, samples: samples, startMs: startMs, toMs: toMs };
      }, function (err) {
        sdk.log('warn', 'energy-monitor: history query failed for ' + key + ': ' + err);
        return { failed: true, samples: [], startMs: toMs, toMs: toMs };
      });
    }

    function counterAtDayStart(key) {
      var nowMs = Date.now();
      var sinceMs = nowMs - BASELINE_LOOKBACK_MS;
      var beforeMs = nowMs - DAY_MS;
      return sdk.queryHistory(meterId, key, {
        fromUtc: new Date(sinceMs).toISOString(), toUtc: new Date(beforeMs).toISOString(), limit: 1
      }).then(function (res) {
        var samples = readSamples(res, sinceMs, beforeMs);
        var newest = null;
        for (var i = 0; i < samples.length; i++) if (!newest || samples[i].at > newest.at) newest = samples[i];
        counterBefore[key] = newest ? newest.v : null;
        renderEnergy();
      }, function (err) {
        sdk.log('warn', 'energy-monitor: energy baseline query failed for ' + key + ': ' + err);
      });
    }

    function renderEnergy() {
      for (var i = 0; i < ENERGY_KEYS.length; i++) {
        var key = ENERGY_KEYS[i];
        var now = counterNow[key], before = counterBefore[key];
        if (now == null || before == null) continue;
        var used = now >= before ? now - before : now;
        sKwh.value.textContent = fmt(used / 1000, 2) + ' kWh';
        return;
      }
      sKwh.value.textContent = '—';
    }

    function trackCounterBaseline(key) {
      setTimeout(function () { trackCounterBaseline(key); }, BASELINE_REFRESH_MS);
      counterAtDayStart(key);
    }

    ENERGY_KEYS.forEach(function (key) {
      sdk.subscribe(meterId, key, function (value) {
        var wh = num(value);
        if (wh == null) return;
        var first = counterNow[key] == null;
        counterNow[key] = wh;
        renderEnergy();
        if (first) trackCounterBaseline(key);
      });
    });

    function downsample(samples, fromMs, toMs) {
      var width = Math.max(1, toMs - fromMs) / SPARK_BUCKETS;
      var sums = [], counts = [];
      for (var i = 0; i < samples.length; i++) {
        var s = samples[i];
        var b = Math.min(SPARK_BUCKETS - 1, Math.floor((s.at - fromMs) / width));
        sums[b] = (sums[b] || 0) + s.v;
        counts[b] = (counts[b] || 0) + 1;
      }
      var pts = [];
      for (var k = 0; k < SPARK_BUCKETS; k++) {
        if (counts[k]) pts.push({ x: (k + 0.5) / SPARK_BUCKETS, v: sums[k] / counts[k] });
      }
      return pts;
    }

    if (showSparkline) {
      Promise.all(POWER_KEYS.map(dayHistory)).then(function (results) {
        var answered = results.filter(function (r) { return !r.failed; });
        if (!answered.length) { renderSparklineNote(sparkSlot, 'History unavailable'); return; }
        var best = answered[0];
        for (var r = 1; r < answered.length; r++) {
          if (answered[r].samples.length > best.samples.length) best = answered[r];
        }
        renderSparkline(sparkSlot, downsample(best.samples, best.startMs, best.toMs), spanLabel(best.startMs, best.toMs));
      }).catch(function (err) {
        sdk.log('error', 'energy-monitor: sparkline render failed: ' + err);
        renderSparklineNote(sparkSlot, 'History unavailable');
      });
    }

    function renderSparklineNote(slot, text) {
      while (slot.firstChild) slot.removeChild(slot.firstChild);
      slot.appendChild(el('div', { style: {
        fontSize: '11px', color: MUTED, paddingTop: '10px'
      }, text: text }));
    }

    function renderSparkline(slot, pts, coverage) {
      if (!pts.length) { renderSparklineNote(slot, 'No power history yet'); return; }
      while (slot.firstChild) slot.removeChild(slot.firstChild);

      var W = 280, H = 40, PAD = 2;
      var min = Infinity, max = -Infinity;
      for (var i = 0; i < pts.length; i++) {
        if (pts[i].v < min) min = pts[i].v;
        if (pts[i].v > max) max = pts[i].v;
      }
      var span = (max - min) || 1;
      var n = pts.length;

      function x(i) { return PAD + pts[i].x * (W - 2 * PAD); }
      function y(v) { return PAD + (1 - (v - min) / span) * (H - 2 * PAD); }

      var line = '';
      for (var j = 0; j < n; j++) {
        line += (j === 0 ? 'M' : 'L') + x(j).toFixed(1) + ' ' + y(pts[j].v).toFixed(1) + ' ';
      }
      var area = line + 'L' + x(n - 1).toFixed(1) + ' ' + (H - PAD) + ' L' + x(0).toFixed(1) + ' ' + (H - PAD) + ' Z';

      var svgNS = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
      svg.setAttribute('width', '100%');
      svg.setAttribute('height', String(H));
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.style.display = 'block';

      var fill = document.createElementNS(svgNS, 'path');
      fill.setAttribute('d', area);
      fill.setAttribute('fill', ACCENT);
      fill.setAttribute('fill-opacity', '0.12');
      svg.appendChild(fill);

      var stroke = document.createElementNS(svgNS, 'path');
      stroke.setAttribute('d', line);
      stroke.setAttribute('fill', 'none');
      stroke.setAttribute('stroke', ACCENT);
      stroke.setAttribute('stroke-width', '1.5');
      stroke.setAttribute('stroke-linejoin', 'round');
      stroke.setAttribute('stroke-linecap', 'round');
      svg.appendChild(stroke);

      var caption = el('div', { style: { fontSize: '10px', color: MUTED, marginTop: '2px' },
        text: coverage + ' · averaged ' + fmt(min, 0) + '–' + fmt(max, 0) + ' W' });

      slot.appendChild(svg);
      slot.appendChild(caption);
    }

    sdk.log('info', 'energy-monitor: ' + meterId + ' initialized (' +
      (extra.length ? extra.length + ' extra meter(s), ' : '') + 'unit=' + unit + ')');
  });
})();
