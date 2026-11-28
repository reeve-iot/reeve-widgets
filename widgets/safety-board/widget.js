(function () {
  'use strict';
  var sdk = window.ReeveWidgetSDK;
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function (k) { if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children || []).forEach(function (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = '#1a1a1a';

  var OK = { bg: '#e7f5ec', fg: '#1b6b3a', dot: '#22a559' };
  var ALERT = { bg: '#fdeaea', fg: '#a31515', dot: '#e23b3b' };
  var INFO = { bg: '#eaf1fb', fg: '#1b4f8a', dot: '#3b7de2' };
  var IDLE = { bg: '#f1f1f3', fg: '#5a5a63', dot: '#a0a0aa' };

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
    { keys: ['smokecodetector.smokeDetected'], icon: '🔥', name: 'Smoke', render: boolHazard('Smoke!', 'Clear') },
    { keys: ['smokecodetector.coDetected'], icon: '☢️', name: 'CO', render: boolHazard('CO!', 'Clear') },
    { keys: ['gasdetector.gasDetected', 'sensor.gasDetected'], icon: '💨', name: 'Gas', render: boolHazard('Gas!', 'Clear') },
    { keys: ['sensor.leakDetected'], icon: '💧', name: 'Leak', render: boolHazard('Leak!', 'Dry') },
    { keys: ['sensor.co2'], icon: '🌫️', name: 'CO₂', render: function (v) {
      if (typeof v !== 'number' || !isFinite(v)) return null;
      var tone = v >= 1500 ? ALERT : (v >= 1000 ? INFO : OK);
      return { label: fmt(v) + ' ppm', tone: tone, value: v };
    } }
  ];

  var SEVERITY = [OK, IDLE, INFO, ALERT];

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

  function toast(message, tone) {
    var t = el('div', { style: {
      position: 'fixed', left: '50%', bottom: '12px', transform: 'translateX(-50%)',
      background: (tone || ALERT).fg, color: '#fff', padding: '6px 12px', borderRadius: '6px',
      font: '12px system-ui, sans-serif', maxWidth: '90%', boxShadow: '0 2px 8px rgba(0,0,0,0.25)', zIndex: '9999'
    }, text: message });
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3200);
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
      background: IDLE.bg, border: '1px solid rgba(0,0,0,0.06)', borderRadius: '8px', padding: '8px 10px'
    } }, [dot, icon, el('div', { style: { display: 'flex', flexDirection: 'column', minWidth: '0' } }, [name, value])]);

    var latest = {};

    function render() {
      var shown = null;
      Object.keys(latest).forEach(function (source) {
        shown = shown ? worse(shown, latest[source]) : latest[source];
      });
      if (!shown) return;
      node.style.background = shown.tone.bg;
      dot.style.background = shown.tone.dot;
      value.style.color = shown.tone.fg;
      value.textContent = shown.label;
    }

    function listen(deviceId, key) {
      return function (v) {
        var r = def.render(v);
        if (!r) return;
        latest[deviceId + ' ' + key] = r;
        render();
      };
    }
    return { node: node, listen: listen };
  }

  function makeAlarmPanel(panelId) {
    var badge = el('span', { style: {
      padding: '2px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: '700',
      background: IDLE.bg, color: IDLE.fg
    }, text: 'Unknown' });

    var alarmState = token(ALARM_STATES);

    function renderState(v) {
      var r = alarmState(v);
      if (!r) return;
      badge.style.background = r.tone.bg;
      badge.style.color = r.tone.fg;
      badge.textContent = r.label;
    }

    function execute(target) {
      sdk.callAction(panelId, 'alarmcontrolpanel.state', target)
        .then(function () { sdk.log('info', 'alarm -> ' + target); })
        .catch(function (err) {
          var msg = String(err);
          sdk.log('error', 'alarm action denied: ' + msg);
          toast('Action denied: ' + msg);
        });
    }

    function btn(label, target, human, tone) {
      var pending = false, timer = null;
      var b = el('button', {
        type: 'button',
        style: {
          flex: '1 1 0', cursor: 'pointer', border: '1px solid rgba(0,0,0,0.12)', borderRadius: '7px',
          padding: '7px 8px', fontSize: '12px', fontWeight: '600', color: tone.fg, background: tone.bg
        },
        text: label
      });
      function reset() {
        pending = false;
        if (timer) { clearTimeout(timer); timer = null; }
        b.textContent = label; b.style.background = tone.bg; b.style.color = tone.fg;
      }
      b.addEventListener('click', function () {
        if (pending) { reset(); execute(target); return; }
        pending = true;
        b.textContent = 'Confirm ' + human + '?';
        b.style.background = '#fde68a'; b.style.color = '#92400e';
        timer = setTimeout(reset, 3000);
      });
      return b;
    }

    var controls = el('div', { style: { display: 'flex', gap: '6px', marginTop: '8px' } }, [
      btn('Arm Away', 'armed_away', 'Arm away', INFO),
      btn('Arm Home', 'armed_home', 'Arm home', INFO),
      btn('Disarm', 'disarmed', 'Disarm', OK)
    ]);

    var wrap = el('div', { style: {
      border: '1px solid rgba(0,0,0,0.08)', borderRadius: '10px', padding: '10px', marginBottom: '12px', background: '#fff'
    } }, [
      el('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } }, [
        el('div', { style: { fontWeight: '700', fontSize: '13px' }, text: 'Alarm panel' }),
        badge
      ]),
      controls
    ]);

    return { node: wrap, set: renderState };
  }

  function hint(message) {
    return el('div', { style: {
      border: '1px dashed rgba(0,0,0,0.18)', borderRadius: '10px', padding: '16px',
      textAlign: 'center', color: '#5a5a63', background: '#fafafb'
    }, text: message });
  }

  sdk.onConfig(function (config) {
    config = config || {};
    root.textContent = '';

    var title = config.boardTitle || config.title || 'Home Safety';

    var header = el('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' } }, [
      el('div', { style: { fontWeight: '700', fontSize: '15px' }, text: title })
    ]);
    root.appendChild(header);

    var areaId = config.area || config.monitoredRoom;
    if (areaId) {
      root.appendChild(el('div', { style: { fontSize: '12px', color: '#5a5a63', marginBottom: '8px' },
        text: 'Monitoring: ' + areaId }));
    }

    var panelId = config.alarmPanel;
    if (panelId) {
      var panel = makeAlarmPanel(panelId);
      root.appendChild(panel.node);
      sdk.subscribe(panelId, 'alarmcontrolpanel.state', panel.set);
    }

    var sensorIds = Array.isArray(config.sensors) ? config.sensors : [];

    if (sensorIds.length === 0 && !panelId) {
      root.appendChild(hint('Configure this widget: bind a sensor list (and optionally an alarm panel) to monitor.'));
      sdk.log('warn', 'safety-board: no sensors or alarm panel bound');
      return;
    }

    if (sensorIds.length > 0) {
      var grid = el('div', { style: {
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '8px'
      } });
      root.appendChild(grid);

      var pills = SENSOR_DEFS.map(function (def) {
        var p = makePill(def);
        grid.appendChild(p.node);
        return p;
      });

      sensorIds.forEach(function (deviceId) {
        if (typeof deviceId !== 'string' || !deviceId) return;
        SENSOR_DEFS.forEach(function (def, i) {
          def.keys.forEach(function (key) {
            sdk.subscribe(deviceId, key, pills[i].listen(deviceId, key));
          });
        });
      });
    }

    sdk.log('info', 'safety-board initialized (' + sensorIds.length + ' sensor device(s)' + (panelId ? ', alarm panel bound' : '') + ')');
  });
})();
