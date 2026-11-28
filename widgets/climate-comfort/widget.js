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

  var MODES = [
    { label: 'Heat', token: 'heat', color: '#e8590c' },
    { label: 'Cool', token: 'cool', color: '#1c7ed6' },
    { label: 'Auto', token: 'auto', color: '#2f9e44' },
    { label: 'Off',  token: 'system_off', color: '#868e96' }
  ];

  sdk.onConfig(function (config) {
    config = config || {};

    var deviceId = config.thermostat;
    if (!deviceId) {
      root.appendChild(el('div', { style: { padding: '20px 12px', textAlign: 'center', color: '#868e96' } }, [
        el('div', { style: { fontSize: '15px', fontWeight: '600', marginBottom: '4px', color: '#495057' }, text: 'Climate Comfort Card' }),
        el('div', { text: 'Configure this widget — bind a thermostat device to get started.' })
      ]));
      sdk.log('warn', 'climate-comfort: no thermostat bound; showing configure hint');
      return;
    }

    var unit = config.unit === 'F' ? 'F' : 'C';
    var step = num(config.step); if (step == null || step <= 0) step = 0.5;
    var minC = num(config.min); if (minC == null) minC = 7;
    var maxC = num(config.max); if (maxC == null) maxC = 30;
    if (minC > maxC) { var t = minC; minC = maxC; maxC = t; }

    function toDisplay(c) { return unit === 'F' ? (c * 9 / 5 + 32) : c; }
    function unitLabel() { return unit === 'F' ? '°F' : '°C'; }
    function clampStep(c) {
      var snapped = Math.round(c / step) * step;
      if (snapped < minC) snapped = minC;
      if (snapped > maxC) snapped = maxC;
      return Math.round(snapped * 1000) / 1000;
    }

    var targetC = null;
    var currentC = null;
    var humidity = null;
    var activeMode = null;
    var toastTimer = null;

    var card = el('div', { style: { maxWidth: '320px', margin: '0 auto' } });

    var setpointValue = el('div', { style: { fontSize: '40px', fontWeight: '700', lineHeight: '1', color: '#1c7ed6' }, text: '—' });
    var setpointUnit = el('div', { style: { fontSize: '13px', color: '#868e96', marginTop: '2px' }, text: 'target ' + unitLabel() });
    var ring = el('div', {
      style: {
        width: '140px', height: '140px', borderRadius: '50%',
        border: '6px solid #e7f5ff', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', margin: '4px auto 0', boxSizing: 'border-box'
      }
    }, [setpointValue, setpointUnit]);

    function stepButton(label, delta) {
      return el('button', {
        type: 'button',
        'aria-label': delta < 0 ? 'Decrease setpoint' : 'Increase setpoint',
        style: {
          width: '40px', height: '40px', borderRadius: '50%', border: '1px solid #ced4da',
          background: '#fff', color: '#1a1a1a', fontSize: '20px', lineHeight: '1', cursor: 'pointer'
        },
        onclick: function () { adjustTarget(delta); }
      }, [label]);
    }
    var minusBtn = stepButton('−', -1);
    var plusBtn = stepButton('+', 1);
    var ringRow = el('div', {
      style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', marginTop: '4px' }
    }, [minusBtn, ring, plusBtn]);

    var curTempEl = el('div', { style: { fontSize: '15px', fontWeight: '600' }, text: '—' });
    var humidityEl = el('div', { style: { fontSize: '15px', fontWeight: '600' }, text: '—' });
    function stat(caption, valueNode) {
      return el('div', { style: { textAlign: 'center', flex: '1' } }, [
        valueNode,
        el('div', { style: { fontSize: '11px', color: '#868e96', marginTop: '2px' }, text: caption })
      ]);
    }
    var statRow = el('div', {
      style: { display: 'flex', gap: '8px', margin: '14px 0', padding: '8px 0', borderTop: '1px solid #f1f3f5', borderBottom: '1px solid #f1f3f5' }
    }, [stat('Current', curTempEl), stat('Humidity', humidityEl)]);

    var modeButtons = {};
    var segment = el('div', {
      style: { display: 'flex', border: '1px solid #ced4da', borderRadius: '8px', overflow: 'hidden' }
    });
    MODES.forEach(function (m, i) {
      var btn = el('button', {
        type: 'button',
        style: {
          flex: '1', padding: '8px 4px', border: 'none', background: '#fff', color: '#495057',
          fontSize: '13px', fontWeight: '600', cursor: 'pointer',
          borderLeft: i === 0 ? 'none' : '1px solid #e9ecef'
        },
        onclick: function () { selectMode(m.token); }
      }, [m.label]);
      modeButtons[m.token] = { node: btn, def: m };
      segment.appendChild(btn);
    });

    var toast = el('div', {
      style: {
        display: 'none', marginTop: '10px', padding: '8px 10px', borderRadius: '6px',
        background: '#fff5f5', color: '#c92a2a', border: '1px solid #ffc9c9', fontSize: '12px'
      }
    });

    card.appendChild(ringRow);
    card.appendChild(statRow);
    card.appendChild(el('div', { style: { fontSize: '11px', color: '#868e96', marginBottom: '4px' }, text: 'Mode' }));
    card.appendChild(segment);
    card.appendChild(toast);
    root.appendChild(card);

    function renderTarget() {
      if (targetC == null) { setpointValue.textContent = '—'; return; }
      setpointValue.textContent = fmt(toDisplay(targetC), unit === 'F' ? 0 : 1);
      minusBtn.disabled = targetC <= minC + 1e-9;
      plusBtn.disabled = targetC >= maxC - 1e-9;
      minusBtn.style.opacity = minusBtn.disabled ? '0.4' : '1';
      plusBtn.style.opacity = plusBtn.disabled ? '0.4' : '1';
    }
    function renderCurrent() {
      curTempEl.textContent = currentC == null ? '—' : (fmt(toDisplay(currentC), unit === 'F' ? 0 : 1) + unitLabel());
    }
    function renderHumidity() {
      humidityEl.textContent = humidity == null ? '—' : (fmt(humidity, 0) + '%');
    }
    function renderMode() {
      Object.keys(modeButtons).forEach(function (token) {
        var entry = modeButtons[token];
        var on = token === activeMode;
        entry.node.style.background = on ? entry.def.color : '#fff';
        entry.node.style.color = on ? '#fff' : '#495057';
      });
    }
    function showToast(msg) {
      toast.textContent = msg;
      toast.style.display = 'block';
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.style.display = 'none'; }, 4000);
    }

    function adjustTarget(direction) {
      var base = targetC != null ? targetC : (currentC != null ? currentC : (minC + maxC) / 2);
      var next = clampStep(base + direction * step);
      if (next === targetC) { renderTarget(); return; }
      targetC = next;
      renderTarget();
      sdk.callAction(deviceId, 'climate.targetTemperature', targetC).then(function () {
        sdk.log('info', 'climate-comfort: setpoint -> ' + targetC + '°C');
      }, function (err) {
        showToast('Could not set temperature' + (err ? ': ' + err : '.'));
        sdk.log('error', 'climate-comfort: setpoint write failed: ' + err);
      });
    }

    function selectMode(token) {
      var prev = activeMode;
      activeMode = token;
      renderMode();
      sdk.callAction(deviceId, 'climate.mode', token).then(function () {
        sdk.log('info', 'climate-comfort: mode -> ' + token);
      }, function (err) {
        activeMode = prev;
        renderMode();
        showToast('Could not change mode' + (err ? ': ' + err : '.'));
        sdk.log('error', 'climate-comfort: mode write failed: ' + err);
      });
    }

    sdk.subscribe(deviceId, 'climate.currentTemperature', function (value) {
      var c = num(value);
      if (c == null) return;
      currentC = c;
      renderCurrent();
    });

    sdk.subscribe(deviceId, 'climate.currentHumidity', function (value) {
      var h = num(value);
      if (h == null) return;
      humidity = h;
      renderHumidity();
    });

    sdk.subscribe(deviceId, 'climate.targetTemperature', function (value) {
      var c = num(value);
      if (c == null) return;
      targetC = clampStep(c);
      renderTarget();
    });

    sdk.subscribe(deviceId, 'climate.mode', function (m) {
      if (typeof m !== 'string') return;
      activeMode = m;
      renderMode();
    });

    renderTarget();
    renderCurrent();
    renderHumidity();
    renderMode();

    sdk.log('info', deviceId + ' initialized');
  });
})();
