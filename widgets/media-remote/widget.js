(function () {
  'use strict';
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = 'CanvasText';
  root.style.background = 'Canvas';

  if (!window.reeve) {
    root.textContent = 'This widget needs a newer version of Reeve.';
    return;
  }

  var SETTLE_MS = 10000;
  var MUTED = 'light-dark(#6b6b76, #a9adb5)';
  var LINE = 'light-dark(#e0e0e6, #45474e)';
  var SURFACE = 'light-dark(#f3f3f6, #303238)';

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

    var deviceId = config.player;
    if (!deviceId || typeof deviceId !== 'string') {
      root.appendChild(el('div', { style: {
        padding: '16px', borderRadius: '8px', background: SURFACE,
        border: '1px dashed ' + LINE, color: MUTED, textAlign: 'center'
      }}, ['Configure this widget — bind a media player device.']));
      widget.log('warn', 'media-remote: no player bound; showing configure hint');
      return;
    }

    var showArt = config.showArt !== false;
    var idleAction = config.idleAction === 'pause' ? 'pause' : 'play';
    var step = Number(config.volumeStep);
    if (!isFinite(step) || step <= 0) step = Number(config.stepSize);
    if (!isFinite(step) || step <= 0) step = 5;

    var current = { name: 'Media player', problem: 'Loading…', canControl: false,
      title: null, artist: null, state: null, volume: null };
    var dragging = false;
    var player = null;
    var volume = optimistic(function () { return current.volume; }, function () { renderVolume(); });

    var card = el('div', { style: {
      display: 'flex', flexDirection: 'column', gap: '12px',
      maxWidth: '420px', padding: '14px', borderRadius: '12px',
      background: 'light-dark(#fff, #1f2125)', border: '1px solid ' + LINE,
      boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
    }});

    var artBlock = null;
    if (showArt) {
      artBlock = el('div', { style: {
        flex: '0 0 auto', width: '56px', height: '56px', borderRadius: '8px',
        background: 'linear-gradient(135deg, light-dark(#ececf2, #34363d), light-dark(#dcdce6, #2a2c31))',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#9a9aa6', fontSize: '22px'
      }}, ['♫']);
    }

    var titleEl = el('div', { style: {
      fontSize: '15px', fontWeight: '600', lineHeight: '1.2',
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
    }, text: current.name });
    var artistEl = el('div', { style: {
      fontSize: '12px', color: MUTED, marginTop: '2px',
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
    }, text: '—' });
    var badgeEl = el('span', { style: {
      display: 'inline-block', marginTop: '6px', padding: '1px 8px',
      borderRadius: '999px', fontSize: '11px', fontWeight: '600'
    }, text: 'Loading…' });

    var metaCol = el('div', { style: { flex: '1 1 auto', minWidth: '0' } },
      [titleEl, artistEl, badgeEl]);

    var topRow = el('div', { style: { display: 'flex', gap: '12px', alignItems: 'center' } },
      artBlock ? [artBlock, metaCol] : [metaCol]);

    function transportBtn(label, glyph, handler) {
      return el('button', {
        type: 'button',
        title: label,
        'aria-label': label,
        style: {
          flex: '1 1 0', padding: '8px 0', cursor: 'pointer',
          fontSize: '16px', lineHeight: '1', color: 'CanvasText',
          background: SURFACE, border: '1px solid ' + LINE,
          borderRadius: '8px'
        },
        onClick: handler,
        text: glyph
      });
    }

    function send(key, value) {
      var values = {};
      values[key] = value;
      return widget.act({ kind: 'deviceCommand', deviceId: deviceId, values: values });
    }

    function sendCommand(token) {
      send('mediaplayer.command', token)
        .then(function () { widget.log('info', 'media-remote: command ' + token); })
        .catch(function (e) { widget.log('error', 'media-remote: command ' + token + ' failed: ' + e.message); });
    }

    var prevBtn = transportBtn('Previous', '⏮', function () { sendCommand('previous'); });
    var playBtn = transportBtn('Play / Pause', '▶', function () {
      sendCommand(playToken());
    });
    var nextBtn = transportBtn('Next', '⏭', function () { sendCommand('next'); });

    function playToken() { return current.state === 'playing' ? 'pause' : idleAction; }

    var transportRow = el('div', { style: { display: 'flex', gap: '8px' } },
      [prevBtn, playBtn, nextBtn]);

    var volLabel = el('span', { style: { fontSize: '12px', color: MUTED, minWidth: '48px' }, text: 'Vol —' });

    function stepBtn(label, glyph, delta) {
      return el('button', {
        type: 'button', title: label, 'aria-label': label,
        style: {
          flex: '0 0 auto', width: '28px', height: '28px', cursor: 'pointer',
          fontSize: '15px', lineHeight: '1', color: 'CanvasText',
          background: SURFACE, border: '1px solid ' + LINE, borderRadius: '6px'
        },
        onClick: function () {
          var shown = volume.value();
          setVolume((shown === null ? 0 : shown) + delta);
        },
        text: glyph
      });
    }

    var slider = el('input', {
      type: 'range', min: '0', max: '100', step: '1', value: '0',
      style: { flex: '1 1 auto', cursor: 'pointer' }
    });

    function setVolume(pct) {
      pct = Math.round(pct);
      if (pct < 0) pct = 0; if (pct > 100) pct = 100;
      volume.move(pct, function () {
        return send('mediaplayer.volume', pct).then(function () { widget.log('info', 'media-remote: volume ' + pct); });
      }, function (e) { widget.log('error', 'media-remote: volume ' + pct + ' failed: ' + e.message); });
    }

    slider.addEventListener('input', function () { dragging = true; volLabel.textContent = 'Vol ' + slider.value; });
    function letGo() {
      dragging = false;
      renderVolume();
    }
    onRelease(slider, letGo);
    slider.addEventListener('change', function () {
      if (slider.disabled) { letGo(); return; }
      dragging = false;
      setVolume(Number(slider.value));
    });

    var volDown = stepBtn('Volume down', '−', -step);
    var volUp = stepBtn('Volume up', '+', step);
    var volRow = el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      [volLabel, volDown, slider, volUp]);

    card.appendChild(topRow);
    card.appendChild(transportRow);
    card.appendChild(volRow);
    root.appendChild(card);

    var BADGE_STYLES = {
      playing: { background: 'light-dark(#e3f6e9, #143321)', color: 'light-dark(#1b7a3d, #7fd6a0)' },
      paused:  { background: 'light-dark(#fff3da, #3b2d0c)', color: 'light-dark(#8a5d0a, #f2c66d)' },
      idle:    { background: 'light-dark(#eef0f3, #2c2e34)', color: 'light-dark(#5a6068, #b4b9c2)' }
    };
    function normalizeState(s) {
      if (typeof s !== 'string') return null;
      if (s === 'playing' || s === 'paused') return s;
      return 'idle';
    }
    function renderState() {
      titleEl.textContent = current.problem
        ? current.name
        : (current.title || (current.state === null ? '—' : 'Nothing playing'));
      artistEl.textContent = current.artist || '—';
      var note = current.problem || (current.canControl ? '' : 'View only');
      badgeEl.textContent = current.problem || (current.state || 'unknown') + (note ? ' · ' + note : '');
      var bs = BADGE_STYLES[current.state] || BADGE_STYLES.idle;
      badgeEl.style.background = bs.background;
      badgeEl.style.color = bs.color;
      playBtn.textContent = current.state === 'playing' ? '⏸' : '▶';
      function able(key, value) { return !current.problem && can(player, key, value); }
      setEnabled(prevBtn, able('mediaplayer.command', 'previous'));
      setEnabled(playBtn, able('mediaplayer.command', playToken()));
      setEnabled(nextBtn, able('mediaplayer.command', 'next'));
      [volDown, slider, volUp].forEach(function (node) { setEnabled(node, able('mediaplayer.volume')); });
    }
    function renderVolume() {
      var shown = volume.value();
      if (!dragging) {
        slider.value = String(shown === null ? 0 : shown);
        volLabel.textContent = 'Vol ' + (shown === null ? '—' : shown);
      }
    }
    renderState();
    renderVolume();

    widget.watch({ kind: 'device', id: deviceId }, function (snapshot) {
      var device = snapshot.status === 'ready' ? snapshot.value : null;
      current.problem = problemOf(snapshot);
      current.canControl = !!device && device.canControl;
      player = device;
      if (device) current.name = device.name;
      if (snapshot.status === 'failed') widget.log('warn', current.name + ': ' + snapshot.message);
      var values = current.problem ? {} : device.values;
      var title = values['mediaplayer.mediaTitle'];
      var artist = values['mediaplayer.mediaArtist'];
      var level = values['mediaplayer.volume'];
      current.title = typeof title === 'string' && title ? title : null;
      current.artist = typeof artist === 'string' && artist ? artist : null;
      current.state = normalizeState(values['mediaplayer.state']);
      current.volume = typeof level === 'number' && isFinite(level) ? Math.max(0, Math.min(100, Math.round(level))) : null;
      renderState();
      renderVolume();
    });

    widget.log('info', 'media-remote initialized (step=' + step + ', art=' + showArt + ', idle=' + idleAction + ')');
  });
})();
