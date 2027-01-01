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

  var WARM_KELVIN = 2700;
  var COOL_KELVIN = 5000;
  var SETTLE_MS = 10000;
  var MUTED = 'light-dark(#5f6368, #a9adb5)';
  var LINE = 'light-dark(#ddd, #45474e)';
  var SURFACE = 'light-dark(#fff, #26282d)';

  function within(range, n) {
    if (typeof range.min === 'number' && n < range.min) return range.min;
    if (typeof range.max === 'number' && n > range.max) return range.max;
    return n;
  }

  function clampPct(n) { return Math.max(0, Math.min(100, Math.round(n))); }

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
    var ids = Array.isArray(config.lights) ? config.lights : [];

    var accent = (typeof config.accent === 'string' && config.accent) ? config.accent : '#7c5cff';
    var transition = (typeof config.transition === 'number') ? config.transition : 1;
    var defaultBrightness = clampPct((typeof config.defaultBrightness === 'number') ? config.defaultBrightness : 60);

    root.style.borderLeft = '3px solid ' + accent;
    root.style.borderRadius = '6px';
    root.style.background = 'color-mix(in srgb, ' + accent + ' 4%, Canvas)';

    root.textContent = '';

    if (!ids.length) {
      root.appendChild(el('div', { style: {
        padding: '14px', textAlign: 'center', color: MUTED,
        border: '1px dashed ' + LINE, borderRadius: '6px'
      } }, [
        el('div', { style: { fontSize: '15px', marginBottom: '4px' }, text: 'Room Light Group' }),
        el('div', { text: 'Configure this widget — bind one or more lights.' })
      ]));
      widget.log('info', 'light-group initialized (unbound)');
      return;
    }

    var header = el('div', { style: {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px'
    } });
    header.appendChild(el('div', { style: { fontWeight: '600', fontSize: '14px' },
      text: 'Room Light Group (' + ids.length + ')' }));

    var masterBtn = el('button', { style: {
      cursor: 'pointer', border: '1px solid ' + accent, borderRadius: '14px',
      padding: '4px 14px', font: 'inherit', color: '#fff', background: accent
    }, type: 'button', text: 'All On' });

    function able(key, value) {
      return lights.filter(function (l) { return !l.problem && can(l.device, key, value); });
    }

    function anyOn() {
      return lights.some(function (l) { return !l.problem && l.on === true; });
    }

    function send(light, values) {
      return widget.act({ kind: 'deviceCommand', deviceId: light.id, values: values });
    }

    function sendToAll(key, value) {
      able(key, value).forEach(function (l) {
        var values = {};
        values[key] = value;
        send(l, values)['catch'](function (err) {
          widget.log('warn', key + ' failed for ' + l.name + ': ' + err.message);
        });
      });
    }

    masterBtn.addEventListener('click', function () { sendToAll('light.isOn', !anyOn()); });
    header.appendChild(masterBtn);
    root.appendChild(header);

    var brightRow = el('div', { style: { marginBottom: '10px' } });
    var brightLabel = el('div', { style: {
      display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: MUTED
    } });
    brightLabel.appendChild(el('span', { text: 'Brightness' }));
    var brightVal = el('span', { style: { fontVariantNumeric: 'tabular-nums' },
      text: defaultBrightness + '%' });
    brightLabel.appendChild(brightVal);
    brightRow.appendChild(brightLabel);

    var slider = el('input', {
      type: 'range', min: '0', max: '100', step: '1', value: String(defaultBrightness),
      style: { width: '100%', accentColor: accent, cursor: 'pointer' }
    });

    var dragging = false;
    var brightness = optimistic(reportedBrightness, renderSlider);

    function reportedBrightness() {
      var known = able('light.brightness').filter(function (l) { return l.brightness !== undefined; });
      if (!known.length) return null;
      return Math.round(known.reduce(function (sum, l) { return sum + l.brightness; }, 0) / known.length);
    }

    function renderSlider() {
      if (dragging) return;
      var shown = brightness.value();
      var position = shown === null ? defaultBrightness : shown;
      var reporting = lights.some(function (l) { return l.problem === 'Loading…'; });
      slider.value = String(position);
      brightVal.textContent = shown !== null ? shown + '%'
        : (reporting || able('light.brightness').length ? position + '%' : '—');
    }

    slider.addEventListener('input', function () {
      dragging = true;
      brightVal.textContent = slider.value + '%';
    });
    function letGo() {
      dragging = false;
      renderSlider();
    }
    onRelease(slider, letGo);
    slider.addEventListener('change', function () {
      if (slider.disabled) { letGo(); return; }
      dragging = false;
      var pct = clampPct(parseInt(slider.value, 10));
      var targets = able('light.brightness');
      brightness.move(pct, function () {
        return Promise.all(targets.map(function (l) {
          var values = { 'light.brightness': within(capabilityOf(l.device, 'light.brightness'), pct) };
          if (can(l.device, 'light.transition', transition)) values['light.transition'] = transition;
          return send(l, values).then(function () { return true; }, function (err) {
            widget.log('warn', 'light.brightness failed for ' + l.name + ': ' + err.message);
            return false;
          });
        })).then(function (results) {
          if (results.indexOf(true) < 0) throw new Error('No light took the brightness');
        });
      }, function () {});
    });
    brightRow.appendChild(slider);
    root.appendChild(brightRow);

    function presetChip(label, kelvin, swatch) {
      return el('button', {
        type: 'button',
        style: {
          cursor: 'pointer', border: '1px solid ' + LINE, borderRadius: '14px',
          padding: '4px 12px', font: 'inherit', background: SURFACE, color: 'CanvasText',
          display: 'inline-flex', alignItems: 'center', gap: '6px'
        },
        onClick: function () { sendToAll('light.colorTemperature', kelvin); }
      }, [
        el('span', { style: {
          width: '10px', height: '10px', borderRadius: '50%', background: swatch, display: 'inline-block'
        } }),
        label
      ]);
    }

    var presets = [
      presetChip('Warm', WARM_KELVIN, '#ffb46b'),
      presetChip('Cool', COOL_KELVIN, '#bcd8ff')
    ];
    root.appendChild(el('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } }, presets));

    var listWrap = el('div', { style: {
      borderTop: '1px solid ' + LINE, paddingTop: '8px',
      display: 'flex', flexDirection: 'column', gap: '6px'
    } });

    var lights = ids.map(function (id, i) {
      var dot = el('span', { style: {
        width: '8px', height: '8px', borderRadius: '50%', background: LINE, display: 'inline-block', flex: '0 0 auto'
      } });
      var nameText = el('span', { style: { flex: '1', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        text: 'Light ' + (i + 1) });
      var stateText = el('span', { style: { color: MUTED, fontVariantNumeric: 'tabular-nums' }, text: 'Loading…' });

      listWrap.appendChild(el('div', { style: {
        display: 'flex', alignItems: 'center', gap: '8px'
      } }, [dot, nameText, stateText]));

      return { id: id, name: 'Light ' + (i + 1), problem: 'Loading…', device: null,
        dot: dot, nameText: nameText, stateText: stateText };
    });
    root.appendChild(listWrap);

    function renderControls() {
      var on = anyOn();
      masterBtn.textContent = on ? 'All Off' : 'All On';
      masterBtn.style.background = on ? accent : SURFACE;
      masterBtn.style.color = on ? '#fff' : 'CanvasText';
      setEnabled(masterBtn, able('light.isOn', !on).length > 0);
      setEnabled(slider, able('light.brightness').length > 0);
      setEnabled(presets[0], able('light.colorTemperature', WARM_KELVIN).length > 0);
      setEnabled(presets[1], able('light.colorTemperature', COOL_KELVIN).length > 0);
      renderSlider();
    }
    renderControls();

    lights.forEach(function (l) {
      widget.watch({ kind: 'device', id: l.id }, function (snapshot) {
        var device = snapshot.status === 'ready' ? snapshot.value : null;
        l.problem = problemOf(snapshot);
        l.device = device;
        l.on = device ? device.values['light.isOn'] : undefined;
        var brightness = device ? device.values['light.brightness'] : undefined;
        l.brightness = typeof brightness === 'number' && isFinite(brightness) ? clampPct(brightness) : undefined;
        if (device) l.name = device.name;
        if (snapshot.status === 'failed') widget.log('warn', l.name + ': ' + snapshot.message);
        l.nameText.textContent = l.name;
        l.stateText.textContent = l.problem || (l.brightness === undefined ? '—' : fmt(l.brightness) + '%');
        l.dot.style.background = !l.problem && l.on === true ? accent : LINE;
        renderControls();
      });
    });

    widget.log('info', 'light-group initialized (' + ids.length + ' light(s))');
  });
})();
