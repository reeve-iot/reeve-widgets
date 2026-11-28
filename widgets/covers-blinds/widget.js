(function () {
  'use strict';
  var sdk = window.ReeveWidgetSDK;
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  function toPosition(v) {
    if (typeof v !== 'number' || !isFinite(v)) return null;
    return Math.max(0, Math.min(100, v));
  }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = '#1a1a1a';

  sdk.onConfig(function (config) {
    config = config || {};

    var ids = Array.isArray(config.covers) ? config.covers : [];

    root.textContent = '';

    if (!ids.length) {
      root.appendChild(el('div', {
        style: { color: '#6b7280', lineHeight: '1.4' }
      }, ['Configure this widget — bind one or more covers to the "covers" list.']));
      sdk.log('info', 'covers-blinds: no covers bound');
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

    function sendState(id, token) {
      sdk.callAction(id, 'cover.state', token)['catch'](function (e) {
        sdk.log('error', 'covers-blinds: cover.state ' + token + ' failed for ' + id + ': ' + e);
      });
    }

    function sendPosition(id, pct) {
      sdk.callAction(id, 'cover.position', pct)['catch'](function (e) {
        sdk.log('error', 'covers-blinds: cover.position ' + pct + ' failed for ' + id + ': ' + e);
      });
    }

    ids.forEach(function (id, idx) {
      var livePos = null;

      var row = el('div', {
        style: {
          border: '1px solid #e5e7eb',
          borderRadius: '8px',
          padding: '10px'
        }
      });

      var shortId = (typeof id === 'string' && id.length > 8) ? (id.slice(0, 8) + '…') : String(id);
      var titleRow = el('div', {
        style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '8px' }
      });
      titleRow.appendChild(el('div', {
        style: { fontWeight: '600' }
      }, ['Cover ' + (idx + 1)]));
      titleRow.appendChild(el('div', {
        style: { fontSize: '11px', color: '#9ca3af' }
      }, [shortId]));
      row.appendChild(titleRow);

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
          background: '#f1f5f9',
          borderRadius: '5px',
          overflow: 'hidden',
          marginBottom: '4px'
        }
      }, [fill]);
      row.appendChild(track);

      var posLabel = el('div', {
        style: { fontSize: '11px', color: '#6b7280', marginBottom: '8px' }
      }, ['Position: —']);
      row.appendChild(posLabel);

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
          onClick: function () { sendState(id, token); }
        }, [label]);
      }
      var btnRow = el('div', {
        style: { display: 'flex', gap: '6px', marginBottom: '10px' }
      }, [
        btn('Open', 'open', '#16a34a'),
        btn('Stop', 'stop', '#6b7280'),
        btn('Close', 'close', '#dc2626')
      ]);
      row.appendChild(btnRow);

      var slider = el('input', {
        type: 'range',
        min: '0',
        max: '100',
        step: '1',
        value: String(defaultPos),
        style: { width: '100%', cursor: 'pointer', accentColor: '#2563eb' }
      });
      slider.addEventListener('change', function () {
        var pct = Number(slider.value);
        sendPosition(id, pct);
      });
      var sliderWrap = el('div', { style: { marginTop: '2px' } }, [slider]);
      row.appendChild(sliderWrap);

      list.appendChild(row);

      sdk.subscribe(id, 'cover.position', function (value) {
        var pos = toPosition(value);
        if (pos == null) return;
        livePos = pos;
        fill.style.width = pos + '%';
        posLabel.textContent = 'Position: ' + fmt(pos) + '%';
        if (document.activeElement !== slider) { slider.value = String(Math.round(pos)); }
      });
    });

    sdk.log('info', 'covers-blinds initialized (' + ids.length + ' cover(s))');
  });
})();
