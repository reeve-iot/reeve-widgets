(function () {
  'use strict';
  var sdk = window.ReeveWidgetSDK;
  var root = document.getElementById('root');

  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }

  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = '#1a1a1a';

  sdk.onConfig(function (config) {
    config = config || {};

    var deviceId = config.player;
    if (!deviceId || typeof deviceId !== 'string') {
      root.appendChild(el('div', { style: {
        padding: '16px', borderRadius: '8px', background: '#f5f5f7',
        border: '1px dashed #c9c9cf', color: '#555', textAlign: 'center'
      }}, ['Configure this widget — bind a media player device.']));
      sdk.log('warn', 'media-remote: no player bound; showing configure hint');
      return;
    }

    var showArt = config.showArt !== false;
    var idleAction = config.idleAction === 'pause' ? 'pause' : 'play';
    var step = Number(config.volumeStep);
    if (!isFinite(step) || step <= 0) step = Number(config.stepSize);
    if (!isFinite(step) || step <= 0) step = 5;

    var current = { title: null, artist: null, state: 'idle', volume: null };

    var card = el('div', { style: {
      display: 'flex', flexDirection: 'column', gap: '12px',
      maxWidth: '420px', padding: '14px', borderRadius: '12px',
      background: '#ffffff', border: '1px solid #e6e6ea',
      boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
    }});

    var artBlock = null;
    if (showArt) {
      artBlock = el('div', { style: {
        flex: '0 0 auto', width: '56px', height: '56px', borderRadius: '8px',
        background: 'linear-gradient(135deg,#ececf2,#dcdce6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: '#9a9aa6', fontSize: '22px'
      }}, ['♫']);
    }

    var titleEl = el('div', { style: {
      fontSize: '15px', fontWeight: '600', lineHeight: '1.2',
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
    }, text: 'Nothing playing' });
    var artistEl = el('div', { style: {
      fontSize: '12px', color: '#6b6b76', marginTop: '2px',
      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'
    }, text: '—' });
    var badgeEl = el('span', { style: {
      display: 'inline-block', marginTop: '6px', padding: '1px 8px',
      borderRadius: '999px', fontSize: '11px', fontWeight: '600'
    }, text: 'idle' });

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
          fontSize: '16px', lineHeight: '1', color: '#1a1a1a',
          background: '#f3f3f6', border: '1px solid #e0e0e6',
          borderRadius: '8px'
        },
        onClick: handler,
        text: glyph
      });
    }

    function sendCommand(token) {
      sdk.callAction(deviceId, 'mediaplayer.command', token)
        .then(function () { sdk.log('info', 'media-remote: command ' + token); })
        .catch(function (e) { sdk.log('error', 'media-remote: command ' + token + ' failed: ' + e); });
    }

    var prevBtn = transportBtn('Previous', '⏮', function () { sendCommand('previous'); });
    var playBtn = transportBtn('Play / Pause', '▶', function () {
      var token = current.state === 'playing' ? 'pause' : idleAction;
      sendCommand(token);
    });
    var nextBtn = transportBtn('Next', '⏭', function () { sendCommand('next'); });

    var transportRow = el('div', { style: { display: 'flex', gap: '8px' } },
      [prevBtn, playBtn, nextBtn]);

    var volLabel = el('span', { style: { fontSize: '12px', color: '#6b6b76', minWidth: '48px' }, text: 'Vol —' });

    function stepBtn(label, glyph, delta) {
      return el('button', {
        type: 'button', title: label, 'aria-label': label,
        style: {
          flex: '0 0 auto', width: '28px', height: '28px', cursor: 'pointer',
          fontSize: '15px', lineHeight: '1', color: '#1a1a1a',
          background: '#f3f3f6', border: '1px solid #e0e0e6', borderRadius: '6px'
        },
        onClick: function () {
          var base = (typeof current.volume === 'number') ? current.volume : 0;
          setVolume(base + delta);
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
      current.volume = pct;
      slider.value = String(pct);
      volLabel.textContent = 'Vol ' + pct;
      sdk.callAction(deviceId, 'mediaplayer.volume', pct)
        .then(function () { sdk.log('info', 'media-remote: volume ' + pct); })
        .catch(function (e) { sdk.log('error', 'media-remote: volume ' + pct + ' failed: ' + e); });
    }

    slider.addEventListener('input', function () { volLabel.textContent = 'Vol ' + slider.value; });
    slider.addEventListener('change', function () { setVolume(Number(slider.value)); });

    var volRow = el('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      [volLabel, stepBtn('Volume down', '−', -step), slider, stepBtn('Volume up', '+', step)]);

    card.appendChild(topRow);
    card.appendChild(transportRow);
    card.appendChild(volRow);
    root.appendChild(card);

    var BADGE_STYLES = {
      playing: { background: '#e3f6e9', color: '#1b7a3d' },
      paused:  { background: '#fff3da', color: '#9a6a12' },
      idle:    { background: '#eef0f3', color: '#5a6068' }
    };
    function normalizeState(s) {
      if (s === 'playing' || s === 'paused') return s;
      return 'idle';
    }
    function renderState() {
      titleEl.textContent = current.title || 'Nothing playing';
      artistEl.textContent = current.artist || '—';
      badgeEl.textContent = current.state;
      var bs = BADGE_STYLES[current.state] || BADGE_STYLES.idle;
      badgeEl.style.background = bs.background;
      badgeEl.style.color = bs.color;
      playBtn.textContent = current.state === 'playing' ? '⏸' : '▶';
    }
    function renderVolume() {
      if (typeof current.volume === 'number') {
        slider.value = String(current.volume);
        volLabel.textContent = 'Vol ' + current.volume;
      }
    }
    renderState();

    sdk.subscribe(deviceId, 'mediaplayer.mediaTitle', function (t) {
      if (typeof t !== 'string') return;
      current.title = t || null;
      renderState();
    });
    sdk.subscribe(deviceId, 'mediaplayer.mediaArtist', function (a) {
      if (typeof a !== 'string') return;
      current.artist = a || null;
      renderState();
    });
    sdk.subscribe(deviceId, 'mediaplayer.state', function (s) {
      if (typeof s !== 'string') return;
      current.state = normalizeState(s);
      renderState();
    });
    sdk.subscribe(deviceId, 'mediaplayer.volume', function (vol) {
      if (typeof vol !== 'number' || !isFinite(vol)) return;
      current.volume = Math.max(0, Math.min(100, Math.round(vol)));
      renderVolume();
    });

    sdk.log('info', 'media-remote: ' + deviceId + ' initialized (step=' + step + ', art=' + showArt + ', idle=' + idleAction + ')');
  });
})();
