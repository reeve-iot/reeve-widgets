(function () {
  'use strict';
  var root = document.getElementById('root');
  var SETTLE_MS = 10000;

  function el(tag, props, children) {
    var n = document.createElement(tag);
    if (props) Object.keys(props).forEach(function (k) {
      if (k === 'style') Object.assign(n.style, props[k]);
      else if (k === 'class') n.className = props[k];
      else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]);
      else if (k === 'text') n.textContent = props[k];
      else n.setAttribute(k, props[k]);
    });
    (children || []).forEach(function (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  function num(v) { return (typeof v === 'number' && Number.isFinite(v)) ? v : null; }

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

  function onRelease(slider, release) {
    ['pointerup', 'pointercancel', 'blur'].forEach(function (type) {
      slider.addEventListener(type, function () { setTimeout(release, 0); });
    });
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

  function connect(start) {
    root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    root.style.padding = '12px';
    root.style.color = 'CanvasText';

    if (!window.reeve) {
      root.textContent = 'This widget needs a newer version of Reeve.';
      return;
    }

    window.reeve.connect().then(start);
  }

  window.widgetParts = {
    root: root, el: el, fmt: fmt, num: num, problemOf: problemOf, capabilityOf: capabilityOf, can: can,
    setEnabled: setEnabled, onRelease: onRelease, optimistic: optimistic, connect: connect
  };
})();
