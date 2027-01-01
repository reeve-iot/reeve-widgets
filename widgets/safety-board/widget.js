(function () {
  'use strict';
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function (k) { if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children || []).forEach(function (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = 'CanvasText';

  if (!window.reeve) {
    root.textContent = 'This widget needs a newer version of Reeve.';
    return;
  }

  var MUTED = 'light-dark(#5a5a63, #b4b4bf)';
  var LINE = 'light-dark(rgba(0,0,0,0.1), rgba(255,255,255,0.14))';

  function problemOf(snapshot) {
    if (snapshot.status === 'loading') return 'Loading…';
    if (snapshot.status === 'missing') return 'Not found';
    if (snapshot.status === 'failed') return 'Failed to load';
    if (snapshot.stale) return 'No connection';
    if (snapshot.value.availability === 'Offline') return 'Offline';
    if (snapshot.value.silent) return 'Not reporting';
    return null;
  }

  function capabilityOf(device, key) {
    return device && device.capabilities.filter(function (c) { return c.key === key; })[0];
  }

  function can(device, key, value) {
    var c = capabilityOf(device, key);
    if (!c || !c.controllable || !device.canControl) return false;
    if (typeof value === 'string') return !c.allowedTokens || c.allowedTokens.indexOf(value) >= 0;
    if (typeof value === 'number') return (typeof c.min !== 'number' || value >= c.min) && (typeof c.max !== 'number' || value <= c.max);
    return true;
  }

  function setEnabled(node, enabled) {
    node.disabled = !enabled;
    node.style.opacity = enabled ? '1' : '0.45';
    node.style.cursor = enabled ? 'pointer' : 'default';
  }

  var OK = { bg: 'light-dark(#e7f5ec, #143321)', fg: 'light-dark(#1b6b3a, #7fd6a0)', dot: '#22a559' };
  var ALERT = { bg: 'light-dark(#fdeaea, #42191b)', fg: 'light-dark(#a31515, #ff9c9c)', dot: '#e23b3b' };
  var INFO = { bg: 'light-dark(#eaf1fb, #152a45)', fg: 'light-dark(#1b4f8a, #9cc3ff)', dot: '#3b7de2' };
  var FAULT = { bg: 'light-dark(#fff3da, #3b2d0c)', fg: 'light-dark(#8a5d0a, #f2c66d)', dot: '#d97706' };
  var IDLE = { bg: 'light-dark(#f1f1f3, #2c2d33)', fg: 'light-dark(#5a5a63, #b4b4bf)', dot: '#a0a0aa' };

  var LOCK_STATES = {
    locked: { label: 'Locked', tone: OK },
    unlocked: { label: 'Unlocked', tone: ALERT },
    jammed: { label: 'Jammed', tone: ALERT },
    unlatched: { label: 'Unlatched', tone: ALERT },
    locking: { label: 'Locking…', tone: INFO },
    unlocking: { label: 'Unlocking…', tone: INFO },
    unknown: { label: 'Unknown', tone: IDLE }
  };

  var ALARM_STATES = {
    disarmed: { label: 'Disarmed', tone: OK },
    armed_home: { label: 'Armed home', tone: INFO },
    armed_away: { label: 'Armed away', tone: INFO },
    armed_night: { label: 'Armed night', tone: INFO },
    armed_vacation: { label: 'Armed vacation', tone: INFO },
    armed_custom_bypass: { label: 'Armed custom bypass', tone: INFO },
    pending: { label: 'Pending…', tone: INFO },
    arming: { label: 'Arming…', tone: INFO },
    disarming: { label: 'Disarming…', tone: INFO },
    triggered: { label: 'TRIGGERED', tone: ALERT }
  };

  function token(states) {
    return function (v) {
      if (typeof v !== 'string') return null;
      return states[v] || { label: v, tone: IDLE };
    };
  }

  var SENSOR_DEFS = [
    { keys: ['lock.lockState'], icon: '🔒', name: 'Door lock', render: token(LOCK_STATES) },
    { keys: ['sensor.contactOpen'], icon: '🚪', name: 'Door contact', render: function (v) {
      if (typeof v !== 'boolean') return null;
      return v ? { label: 'Open', tone: ALERT } : { label: 'Closed', tone: OK };
    } },
    { keys: ['sensor.occupancyDetected', 'sensor.presenceDetected'], icon: '🚶', name: 'Presence', render: function (v) {
      if (typeof v !== 'boolean') return null;
      return v ? { label: 'Occupied', tone: INFO } : { label: 'Clear', tone: OK };
    } },
    { keys: ['smokecodetector.smokeDetected'], icon: '🔥', name: 'Smoke', render: boolHazard('Smoke!', 'Clear'), detector: 'smokecodetector' },
    { keys: ['smokecodetector.coDetected'], icon: '☢️', name: 'CO', render: boolHazard('CO!', 'Clear'), detector: 'smokecodetector' },
    { keys: ['gasdetector.gasDetected', 'sensor.gasDetected'], icon: '💨', name: 'Gas', render: boolHazard('Gas!', 'Clear'), detector: 'gasdetector' },
    { keys: ['sensor.leakDetected'], icon: '💧', name: 'Leak', render: boolHazard('Leak!', 'Dry') },
    { keys: ['sensor.co2'], icon: '🌫️', name: 'CO₂', render: function (v) {
      if (typeof v !== 'number' || !isFinite(v)) return null;
      var tone = v >= 1500 ? ALERT : (v >= 1000 ? INFO : OK);
      return { label: fmt(v) + ' ppm', tone: tone, value: v };
    } }
  ];

  var SEVERITY = [OK, IDLE, INFO, FAULT, ALERT];

  function typeOf(sensor) {
    var snapshot = sensor.snapshot;
    return snapshot.status === 'ready' && snapshot.value.type !== 'Unknown' ? snapshot.value.type : null;
  }

  function isPlaced(sensor) {
    return Object.keys(sensor.keys).length > 0 || typeOf(sensor) !== null;
  }

  function mayFeed(sensor, def) {
    if (Object.keys(sensor.keys).length) return def.keys.some(function (key) { return sensor.keys[key]; });
    var prefix = typeOf(sensor).toLowerCase() + '.';
    return def.keys.some(function (key) { return key.indexOf(prefix) === 0; });
  }

  var DETECTOR_FAULTS = { faultDetected: 'Fault', endOfLife: 'End of life' };

  function faultOf(detector, values) {
    var wrong = Object.keys(DETECTOR_FAULTS).filter(function (key) { return values[detector + '.' + key] === true; });
    return wrong.length ? { label: wrong.map(function (key) { return DETECTOR_FAULTS[key]; }).join(', '), tone: FAULT } : null;
  }

  function boolHazard(alertLabel, okLabel) {
    return function (v) {
      if (typeof v !== 'boolean') return null;
      return v ? { label: alertLabel, tone: ALERT } : { label: okLabel, tone: OK };
    };
  }

  function worse(a, b) {
    var sa = SEVERITY.indexOf(a.tone), sb = SEVERITY.indexOf(b.tone);
    if (sa !== sb) return sa > sb ? a : b;
    if (typeof a.value === 'number' && typeof b.value === 'number') return a.value >= b.value ? a : b;
    return a;
  }

  function toast(message) {
    var t = el('div', { style: {
      position: 'fixed', left: '50%', bottom: '12px', transform: 'translateX(-50%)',
      background: '#a31515', color: '#fff', padding: '6px 12px', borderRadius: '6px',
      font: '12px system-ui, sans-serif', maxWidth: '90%', boxShadow: '0 2px 8px rgba(0,0,0,0.25)', zIndex: '9999'
    }, text: message });
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
  }

  function safetyProblemOf(snapshot) {
    return problemOf(snapshot) || (snapshot.value.availability === 'Online' ? null : 'Status unknown');
  }

  function makePill(def) {
    var dot = el('span', { style: {
      width: '8px', height: '8px', borderRadius: '50%', background: IDLE.dot, flex: '0 0 auto'
    } });
    var icon = el('span', { style: { fontSize: '15px', lineHeight: '1' }, text: def.icon });
    var name = el('div', { style: { fontWeight: '600', fontSize: '12px' }, text: def.name });
    var value = el('div', { style: { fontSize: '12px', color: IDLE.fg }, text: 'Waiting…' });
    var node = el('div', { style: {
      display: 'flex', alignItems: 'center', gap: '8px',
      background: IDLE.bg, border: '1px solid ' + LINE, borderRadius: '8px', padding: '8px 10px'
    } }, [dot, icon, el('div', { style: { display: 'flex', flexDirection: 'column', minWidth: '0' } }, [name, value])]);

    function readingOf(sensor) {
      var snapshot = sensor.snapshot;
      var readings = snapshot.status === 'ready'
        ? def.keys.map(function (key) { return def.render(snapshot.value.values[key]); }).filter(Boolean)
        : [];
      var fault = snapshot.status === 'ready' && def.detector ? faultOf(def.detector, snapshot.value.values) : null;
      var current = readings.concat(fault || []).reduce(function (a, b) { return a ? worse(a, b) : b; }, null);
      var problem = safetyProblemOf(snapshot);
      var shown;
      if (!problem) shown = current || { label: 'No value', tone: IDLE };
      else if (current && current.tone === ALERT) shown = { label: current.label + ' (last known)', tone: ALERT };
      else shown = { label: problem, tone: IDLE };
      if (shown.tone === OK) return shown;
      return { label: shown.label + ' · ' + sensor.name, tone: shown.tone, value: shown.value };
    }

    function render(sensors) {
      var shown = null, loading = false, unplaced = false, unknown = [];
      sensors.forEach(function (sensor) {
        if (!isPlaced(sensor)) {
          if (sensor.snapshot.status === 'loading') loading = true;
          else unplaced = true;
          return;
        }
        if (!mayFeed(sensor, def)) return;
        var reading = readingOf(sensor);
        if (reading.tone === IDLE) unknown.push(reading.label);
        shown = shown ? worse(shown, reading) : reading;
      });
      if (shown && (shown.tone === INFO || shown.tone === FAULT) && unknown.length) {
        shown = { label: [shown.label].concat(unknown).join(', '), tone: shown.tone };
      }
      if (!shown || shown.tone === OK) {
        if (loading) shown = { label: 'Waiting…', tone: IDLE };
        else if (unplaced) shown = { label: 'Unknown', tone: IDLE };
        else if (!shown) shown = { label: 'No sensor', tone: IDLE };
      }
      node.style.background = shown.tone.bg;
      dot.style.background = shown.tone.dot;
      value.style.color = shown.tone.fg;
      value.textContent = shown.label;
    }

    return { node: node, render: render };
  }

  function makeAlarmPanel(widget, panelId) {
    var badge = el('span', { style: {
      padding: '2px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: '700',
      background: IDLE.bg, color: IDLE.fg
    }, text: 'Loading…' });

    var alarmState = token(ALARM_STATES);

    function execute(target) {
      widget.act({ kind: 'deviceCommand', deviceId: panelId, values: { 'alarmcontrolpanel.state': target } })
        .then(function () { widget.log('info', 'alarm -> ' + target); })
        .catch(function (err) {
          widget.log('error', 'alarm action denied: ' + err.message);
          toast('Action denied: ' + err.message);
        });
    }

    var resets = [];

    function btn(label, target, human, tone) {
      var pending = false, timer = null;
      var b = el('button', {
        type: 'button',
        style: {
          flex: '1 1 0', cursor: 'pointer', border: '1px solid ' + LINE, borderRadius: '7px',
          padding: '7px 8px', fontSize: '12px', fontWeight: '600', color: tone.fg, background: tone.bg
        },
        text: label
      });
      function reset() {
        pending = false;
        if (timer) { clearTimeout(timer); timer = null; }
        b.textContent = label; b.style.background = tone.bg; b.style.color = tone.fg;
      }
      resets.push(reset);
      b.addEventListener('click', function () {
        if (pending) { reset(); execute(target); return; }
        pending = true;
        b.textContent = 'Confirm ' + human + '?';
        b.style.background = '#fde68a'; b.style.color = '#92400e';
        timer = setTimeout(reset, 3000);
      });
      return b;
    }

    var buttons = [
      btn('Arm Away', 'armed_away', 'Arm away', INFO),
      btn('Arm Home', 'armed_home', 'Arm home', INFO),
      btn('Disarm', 'disarmed', 'Disarm', OK)
    ];
    var controls = el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } }, buttons);

    var wrap = el('div', { style: {
      border: '1px solid ' + LINE, borderRadius: '10px', padding: '10px', marginBottom: '12px'
    } }, [
      el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } }, [
        el('div', { style: { fontWeight: '700', fontSize: '13px' }, text: 'Alarm panel' }),
        badge
      ]),
      controls
    ]);

    function enable(device) {
      ['armed_away', 'armed_home', 'disarmed'].forEach(function (target, i) {
        var enabled = can(device, 'alarmcontrolpanel.state', target);
        if (!enabled) resets[i]();
        setEnabled(buttons[i], enabled);
      });
    }
    enable(null);

    function show(snapshot) {
      var problem = safetyProblemOf(snapshot);
      var state = snapshot.status === 'ready' ? alarmState(snapshot.value.values['alarmcontrolpanel.state']) : null;
      var shown;
      if (!problem) shown = state || { label: 'Unknown', tone: IDLE };
      else if (state && state.tone === ALERT) shown = { label: state.label + ' (last known)', tone: ALERT };
      else shown = { label: problem, tone: IDLE };
      if (snapshot.status === 'ready' && !problem && !snapshot.value.canControl) {
        shown = { label: shown.label + ' · View only', tone: shown.tone };
      }
      badge.style.background = shown.tone.bg;
      badge.style.color = shown.tone.fg;
      badge.textContent = shown.label;
      enable(problem ? null : snapshot.value);
    }

    return { node: wrap, show: show };
  }

  function hint(message) {
    return el('div', { style: {
      border: '1px dashed ' + LINE, borderRadius: '10px', padding: '16px',
      textAlign: 'center', color: MUTED
    }, text: message });
  }

  window.reeve.connect().then(function (widget) {
    var config = widget.config;
    root.textContent = '';

    var title = config.boardTitle || config.title || 'Home Safety';

    var header = el('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' } }, [
      el('div', { style: { fontWeight: '700', fontSize: '15px' }, text: title })
    ]);
    root.appendChild(header);

    var areaId = config.area || config.monitoredRoom;
    var areaNote = el('div', { style: { fontSize: '12px', color: MUTED, marginBottom: '8px', display: 'none' } });
    root.appendChild(areaNote);

    function noteArea(snapshot) {
      if (snapshot.status !== 'ready' || !areaId || snapshot.value.roomId !== areaId || !snapshot.value.roomName) return;
      areaNote.textContent = 'Monitoring: ' + snapshot.value.roomName;
      areaNote.style.display = 'block';
    }

    var panelId = config.alarmPanel;
    if (panelId) {
      var panel = makeAlarmPanel(widget, panelId);
      root.appendChild(panel.node);
      widget.watch({ kind: 'device', id: panelId }, function (snapshot) {
        if (snapshot.status === 'failed') widget.log('warn', 'safety-board: alarm panel: ' + snapshot.message);
        noteArea(snapshot);
        panel.show(snapshot);
      });
    }

    var sensorIds = (Array.isArray(config.sensors) ? config.sensors : []).filter(function (id) {
      return typeof id === 'string' && id;
    });

    if (sensorIds.length === 0 && !panelId) {
      root.appendChild(hint('Configure this widget: bind a sensor list (and optionally an alarm panel) to monitor.'));
      widget.log('warn', 'safety-board: no sensors or alarm panel bound');
      return;
    }

    if (sensorIds.length > 0) {
      var warning = el('div', { style: {
        display: 'none', marginBottom: '8px', padding: '8px 10px', borderRadius: '8px',
        background: ALERT.bg, color: ALERT.fg, fontSize: '12px'
      } });
      root.appendChild(warning);

      var grid = el('div', { style: {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '8px'
      } });
      root.appendChild(grid);

      var pills = SENSOR_DEFS.map(function (def) {
        var p = makePill(def);
        grid.appendChild(p.node);
        return p;
      });

      var sensors = sensorIds.map(function (id) {
        return { id: id, name: 'A bound sensor', keys: {}, snapshot: { status: 'loading' } };
      });

      var render = function () {
        var unplaced = sensors.filter(function (sensor) {
          return sensor.snapshot.status !== 'loading' && !isPlaced(sensor);
        });
        var missing = unplaced.filter(function (sensor) { return sensor.snapshot.status === 'missing'; });
        var listed = unplaced.filter(function (sensor) { return missing.indexOf(sensor) < 0; }).concat(missing).map(function (sensor) {
          return sensor.name + ': ' + (safetyProblemOf(sensor.snapshot) || 'No value');
        }).join(' · ');
        warning.textContent = missing.length ? listed + '. Check the widget settings.' : listed;
        warning.style.display = unplaced.length ? 'block' : 'none';
        pills.forEach(function (pill) { pill.render(sensors); });
      };

      sensors.forEach(function (sensor) {
        widget.watch({ kind: 'device', id: sensor.id }, function (snapshot) {
          sensor.snapshot = snapshot;
          if (snapshot.status === 'ready') {
            sensor.name = snapshot.value.name;
            snapshot.value.capabilities.forEach(function (capability) { sensor.keys[capability.key] = true; });
            Object.keys(snapshot.value.values).forEach(function (key) { sensor.keys[key] = true; });
          }
          if (snapshot.status === 'failed') widget.log('warn', 'safety-board: ' + sensor.name + ': ' + snapshot.message);
          noteArea(snapshot);
          render();
        });
      });
    }

    widget.log('info', 'safety-board initialized (' + sensorIds.length + ' sensor device(s)' + (panelId ? ', alarm panel bound' : '') + ')');
  });
})();
