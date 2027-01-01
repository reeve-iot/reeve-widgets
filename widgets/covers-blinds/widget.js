(function () {
  'use strict';
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  function toPosition(v) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return Math.max(0, Math.min(100, v));
  }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = 'CanvasText';
  root.style.background = 'Canvas';

  if (!window.reeve) {
    root.textContent = 'This widget needs a newer version of Reeve.';
    return;
  }

  var SETTLE_MS = 10000;
  var MUTED = 'light-dark(#6b7280, #a9adb5)';
  var LINE = 'light-dark(#e5e7eb, #45474e)';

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

  function onRelease(slider, release) {
    ['pointerup', 'pointercancel', 'blur'].forEach(function (type) {
      slider.addEventListener(type, function () { setTimeout(release, 0); });
    });
  }

  function setEnabled(node, enabled) {
    node.disabled = !enabled;
    node.style.opacity = enabled ? '1' : '0.45';
    node.style.cursor = enabled ? 'pointer' : 'default';
  }

  function optimistic(read, render) {
    var wanted = null, before = null, timer = null, sent = 0, onTheWay = [];
    function forget() { wanted = null; onTheWay = []; clearTimeout(timer); }
    function arm() {
      clearTimeout(timer);
      timer = setTimeout(function () { forget(); render(); }, SETTLE_MS);
    }
    return {
      value: function () {
        var live = read();
        if (wanted !== null && live !== before) {
          var own = onTheWay.indexOf(live);
          if (own >= 0 && own < onTheWay.length - 1) {
            onTheWay.splice(0, own + 1);
            before = live;
          } else forget();
        } else if (wanted === live && onTheWay.length < 2) forget();
        return wanted === null ? live : wanted;
      },
      move: function (next, send, failed) {
        var mine = ++sent;
        before = read();
        wanted = next;
        onTheWay.push(next);
        clearTimeout(timer);
        render();
        send().then(function () {
          if (mine === sent && wanted !== null) arm();
        }, function (err) {
          if (mine === sent) forget();
          else if (onTheWay.indexOf(next) >= 0) onTheWay.splice(onTheWay.indexOf(next), 1);
          render();
          failed(err);
        });
      }
    };
  }

  window.reeve.connect().then(function (widget) {
    var config = widget.config;

    var ids = Array.isArray(config.covers) ? config.covers : [];

    root.textContent = '';

    if (!ids.length) {
      root.appendChild(el('div', {
        style: { color: MUTED, lineHeight: '1.4' }
      }, ['Configure this widget — bind one or more covers to the "covers" list.']));
      widget.log('info', 'covers-blinds: no covers bound');
      return;
    }

    var defaultPos = Number(config.defaultPosition);
    if (isNaN(defaultPos)) defaultPos = 50;
    if (defaultPos < 0) defaultPos = 0;
    if (defaultPos > 100) defaultPos = 100;

    root.appendChild(el('div', {
      style: { fontWeight: '600', fontSize: '14px', marginBottom: '10px' }
    }, ['Covers & Blinds']));

    var list = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });
    root.appendChild(list);

    ids.forEach(function (id, idx) {
      var name = 'Cover ' + (idx + 1);
      var livePos = null;
      var dragging = false;

      var row = el('div', {
        style: {
          border: '1px solid ' + LINE,
          borderRadius: '8px',
          padding: '10px'
        }
      });

      var nameText = el('div', {
        style: { fontWeight: '600', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
      }, [name]);
      var stateText = el('div', { style: { fontSize: '11px', color: MUTED, flex: '0 0 auto' } }, ['Loading…']);
      row.appendChild(el('div', {
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', marginBottom: '8px' }
      }, [nameText, stateText]));

      var fill = el('div', {
        style: {
          height: '100%',
          width: '0%',
          background: '#2563eb',
          borderRadius: '5px',
          transition: 'width 160ms ease'
        }
      });
      var track = el('div', {
        style: {
          position: 'relative',
          height: '10px',
          background: 'light-dark(#f1f5f9, #33363d)',
          borderRadius: '5px',
          overflow: 'hidden',
          marginBottom: '4px'
        }
      }, [fill]);
      row.appendChild(track);

      var posLabel = el('div', {
        style: { fontSize: '11px', color: MUTED, marginBottom: '8px' }
      }, ['Position: —']);
      row.appendChild(posLabel);

      function send(key, value) {
        var values = {};
        values[key] = value;
        return widget.act({ kind: 'deviceCommand', deviceId: id, values: values });
      }

      function failed(key, value) {
        return function (err) {
          widget.log('error', 'covers-blinds: ' + key + ' ' + value + ' failed for ' + name + ': ' + err.message);
        };
      }

      function btn(label, token, bg) {
        return el('button', {
          type: 'button',
          style: {
            flex: '1',
            padding: '6px 8px',
            fontSize: '12px',
            fontWeight: '600',
            color: '#fff',
            background: bg,
            border: 'none',
            borderRadius: '6px',
            cursor: 'pointer'
          },
          onClick: function () { send('cover.state', token)['catch'](failed('cover.state', token)); }
        }, [label]);
      }
      var buttons = [
        btn('Open', 'open', '#16a34a'),
        btn('Stop', 'stop', '#6b7280'),
        btn('Close', 'close', '#dc2626')
      ];
      row.appendChild(el('div', {
        style: { display: 'flex', gap: '6px', marginBottom: '10px' }
      }, buttons));

      var slider = el('input', {
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
        value: String(defaultPos),
        style: { width: '100%', cursor: 'pointer', accentColor: '#2563eb' }
      });

      var position = optimistic(function () { return livePos; }, renderSlider);

      function renderSlider() {
        var shown = position.value();
        if (!dragging) slider.value = String(shown === null ? defaultPos : Math.round(shown));
      }

      slider.addEventListener('input', function () { dragging = true; });
      function letGo() {
        dragging = false;
        renderSlider();
      }
      onRelease(slider, letGo);
      slider.addEventListener('change', function () {
        if (slider.disabled) { letGo(); return; }
        dragging = false;
        var pct = Number(slider.value);
        position.move(pct, function () { return send('cover.position', pct); }, failed('cover.position', pct));
      });
      row.appendChild(el('div', { style: { marginTop: '2px' } }, [slider]));

      list.appendChild(row);

      widget.watch({ kind: 'device', id: id }, function (snapshot) {
        var device = snapshot.status === 'ready' ? snapshot.value : null;
        var problem = problemOf(snapshot);
        if (device) name = device.name;
        if (snapshot.status === 'failed') widget.log('warn', name + ': ' + snapshot.message);
        livePos = problem ? null : toPosition(device.values['cover.position']);
        nameText.textContent = name;
        stateText.textContent = problem || (device.canControl ? '' : 'View only');
        fill.style.width = (livePos === null ? 0 : livePos) + '%';
        posLabel.textContent = 'Position: ' + (livePos === null ? '—' : fmt(livePos) + '%');
        ['open', 'stop', 'close'].forEach(function (token, i) {
          setEnabled(buttons[i], !problem && can(device, 'cover.state', token));
        });
        setEnabled(slider, !problem && can(device, 'cover.position'));
        renderSlider();
      });
    });

    widget.log('info', 'covers-blinds initialized (' + ids.length + ' cover(s))');
  });
})();
