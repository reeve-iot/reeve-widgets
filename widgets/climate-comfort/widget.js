(function () {
  'use strict';
  var parts = window.widgetParts;
  var root = parts.root;
  var { el, fmt, num, problemOf, capabilityOf, can, setEnabled, optimistic } = parts;

  var MUTED = 'light-dark(#6b7280, #a9adb5)';
  var LINE = 'light-dark(#ced4da, #45474e)';
  var SURFACE = 'light-dark(#fff, #26282d)';

  var MODES = [
    { label: 'Heat', token: 'heat', color: '#e8590c' },
    { label: 'Cool', token: 'cool', color: '#1c7ed6' },
    { label: 'Auto', token: 'auto', color: '#2f9e44' },
    { label: 'Off',  token: 'system_off', color: 'light-dark(#5f6368, #c3c7cf)', ink: 'light-dark(#fff, #16171a)' }
  ];

  parts.connect(function (widget) {
    var config = widget.config;

    var deviceId = config.thermostat;
    if (!deviceId) {
      root.appendChild(el('div', { style: { padding: '20px 12px', textAlign: 'center', color: MUTED } }, [
        el('div', { style: { fontSize: '15px', fontWeight: '600', marginBottom: '4px', color: 'CanvasText' }, text: 'Climate Comfort Card' }),
        el('div', { text: 'Configure this widget — bind a thermostat device to get started.' })
      ]));
      widget.log('warn', 'climate-comfort: no thermostat bound; showing configure hint');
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
      if (snapped < lowC) snapped = lowC;
      if (snapped > highC) snapped = highC;
      return Math.round(snapped * 1000) / 1000;
    }

    var name = 'Thermostat';
    var problem = 'Loading…';
    var canControl = false;
    var thermostat = null;
    var lowC = minC;
    var highC = maxC;
    var targetC = null;
    var currentC = null;
    var humidity = null;
    var liveMode = null;
    var toastTimer = null;
    var target = optimistic(function () { return targetC; }, function () { renderTarget(); });
    var mode = optimistic(function () { return liveMode; }, function () { renderMode(); });

    var card = el('div', { style: { maxWidth: '320px', margin: '0 auto' } });

    var status = el('div', { style: { display: 'none', textAlign: 'center', color: MUTED, marginBottom: '6px' } });
    var setpointValue = el('div', { style: { fontSize: '40px', fontWeight: '700', lineHeight: '1', color: '#1c7ed6' }, text: '—' });
    var setpointUnit = el('div', { style: { fontSize: '13px', color: MUTED, marginTop: '2px' }, text: 'target ' + unitLabel() });
    var ring = el('div', {
      style: {
        width: '140px', height: '140px', borderRadius: '50%',
        border: '6px solid light-dark(#e7f5ff, #1c3a52)', display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', margin: '4px auto 0', boxSizing: 'border-box'
      }
    }, [setpointValue, setpointUnit]);

    function stepButton(label, delta) {
      return el('button', {
        type: 'button',
        'aria-label': delta < 0 ? 'Decrease setpoint' : 'Increase setpoint',
        style: {
          width: '40px', height: '40px', borderRadius: '50%', border: '1px solid ' + LINE,
          background: SURFACE, color: 'CanvasText', fontSize: '20px', lineHeight: '1', cursor: 'pointer'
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
        el('div', { style: { fontSize: '11px', color: MUTED, marginTop: '2px' }, text: caption })
      ]);
    }
    var statRow = el('div', {
      style: { display: 'flex', gap: '8px', margin: '14px 0', padding: '8px 0', borderTop: '1px solid ' + LINE, borderBottom: '1px solid ' + LINE }
    }, [stat('Current', curTempEl), stat('Humidity', humidityEl)]);

    var modeButtons = {};
    var segment = el('div', {
      style: { display: 'flex', border: '1px solid ' + LINE, borderRadius: '8px', overflow: 'hidden' }
    });
    MODES.forEach(function (m, i) {
      var btn = el('button', {
        type: 'button',
        style: {
          flex: '1', padding: '8px 4px', border: 'none', background: SURFACE, color: 'CanvasText',
          fontSize: '13px', fontWeight: '600', cursor: 'pointer',
          borderLeft: i === 0 ? 'none' : '1px solid ' + LINE
        },
        onclick: function () { selectMode(m.token); }
      }, [m.label]);
      modeButtons[m.token] = { node: btn, def: m };
      segment.appendChild(btn);
    });

    var toast = el('div', {
      style: {
        display: 'none', marginTop: '10px', padding: '8px 10px', borderRadius: '6px',
        background: 'light-dark(#fff5f5, #3d1d1f)', color: 'light-dark(#c92a2a, #ffa8a8)', border: '1px solid light-dark(#ffc9c9, #7a3236)', fontSize: '12px'
      }
    });

    card.appendChild(status);
    card.appendChild(ringRow);
    card.appendChild(statRow);
    card.appendChild(el('div', { style: { fontSize: '11px', color: MUTED, marginBottom: '4px' }, text: 'Mode' }));
    card.appendChild(segment);
    card.appendChild(toast);
    root.appendChild(card);

    function usable(key, value) { return !problem && can(thermostat, key, value); }

    function renderTarget() {
      var shown = target.value();
      setpointValue.textContent = shown === null ? '—' : fmt(toDisplay(shown), unit === 'F' ? 0 : 1);
      var settable = usable('climate.targetTemperature');
      setEnabled(minusBtn, settable && (shown === null || shown > lowC + 1e-9));
      setEnabled(plusBtn, settable && (shown === null || shown < highC - 1e-9));
    }
    function renderCurrent() {
      curTempEl.textContent = currentC == null ? '—' : (fmt(toDisplay(currentC), unit === 'F' ? 0 : 1) + unitLabel());
    }
    function renderHumidity() {
      humidityEl.textContent = humidity == null ? '—' : (fmt(humidity, 0) + '%');
    }
    function renderMode() {
      var active = mode.value();
      Object.keys(modeButtons).forEach(function (token) {
        var entry = modeButtons[token];
        var on = token === active;
        entry.node.style.background = on ? entry.def.color : SURFACE;
        entry.node.style.color = on ? entry.def.ink || '#fff' : 'CanvasText';
        setEnabled(entry.node, usable('climate.mode', token));
      });
    }
    function showToast(msg) {
      toast.textContent = msg;
      toast.style.display = 'block';
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(function () { toast.style.display = 'none'; }, 4000);
    }

    function write(key, value) {
      var values = {};
      values[key] = value;
      return function () { return widget.act({ kind: 'deviceCommand', deviceId: deviceId, values: values }); };
    }

    function failed(what, log) {
      return function (err) {
        showToast(what + ': ' + err.message);
        widget.log('error', 'climate-comfort: ' + log + ' write failed: ' + err.message);
      };
    }

    function adjustTarget(direction) {
      var shown = target.value();
      var base = shown !== null ? shown : (currentC !== null ? currentC : (lowC + highC) / 2);
      var next = clampStep(base + direction * step);
      if (next === shown) return;
      target.move(next, write('climate.targetTemperature', next), failed('Could not set temperature', 'setpoint'));
    }

    function selectMode(token) {
      mode.move(token, write('climate.mode', token), failed('Could not change mode', 'mode'));
    }

    widget.watch({ kind: 'device', id: deviceId }, function (snapshot) {
      var device = snapshot.status === 'ready' ? snapshot.value : null;
      problem = problemOf(snapshot);
      canControl = !!device && device.canControl;
      thermostat = device;
      var range = capabilityOf(device, 'climate.targetTemperature') || {};
      lowC = typeof range.min === 'number' ? Math.max(minC, range.min) : minC;
      highC = typeof range.max === 'number' ? Math.min(maxC, range.max) : maxC;
      if (device) name = device.name;
      if (snapshot.status === 'failed') widget.log('warn', name + ': ' + snapshot.message);
      var values = problem ? {} : device.values;
      var setpoint = num(values['climate.targetTemperature']);
      targetC = setpoint;
      currentC = num(values['climate.currentTemperature']);
      humidity = num(values['climate.currentHumidity']);
      liveMode = typeof values['climate.mode'] === 'string' ? values['climate.mode'] : null;
      var note = problem || (canControl ? '' : 'View only');
      status.textContent = name + ': ' + note;
      status.style.display = note ? 'block' : 'none';
      renderTarget();
      renderCurrent();
      renderHumidity();
      renderMode();
    });

    renderTarget();
    renderCurrent();
    renderHumidity();
    renderMode();

    widget.log('info', 'climate-comfort initialized');
  });
})();
