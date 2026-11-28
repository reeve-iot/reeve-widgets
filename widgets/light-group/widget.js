(function () {
  'use strict';
  var sdk = window.ReeveWidgetSDK;
  var root = document.getElementById('root');
  function el(tag, props, children) { var n = document.createElement(tag); if (props) Object.keys(props).forEach(function(k){ if (k === 'style') Object.assign(n.style, props[k]); else if (k === 'class') n.className = props[k]; else if (k.indexOf('on') === 0 && typeof props[k] === 'function') n.addEventListener(k.slice(2).toLowerCase(), props[k]); else if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (children||[]).forEach(function(c){ n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n; }
  function fmt(n, dp) { return (typeof n === 'number') ? n.toFixed(dp == null ? 0 : dp) : '—'; }
  root.style.font = '13px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
  root.style.padding = '12px';
  root.style.color = '#1a1a1a';

  var WARM_KELVIN = 2700;
  var COOL_KELVIN = 5000;

  function clampPct(n) { return Math.max(0, Math.min(100, Math.round(n))); }

  sdk.onConfig(function (config) {
    config = config || {};
    var ids = Array.isArray(config.lights) ? config.lights : [];

    var accent = (typeof config.accent === 'string' && config.accent) ? config.accent : '#7c5cff';
    var transition = (typeof config.transition === 'number') ? config.transition : 1;
    var defaultBrightness = clampPct((typeof config.defaultBrightness === 'number') ? config.defaultBrightness : 60);

    root.style.borderLeft = '3px solid ' + accent;
    root.style.borderRadius = '6px';
    root.style.background = 'color-mix(in srgb, ' + accent + ' 4%, transparent)';

    root.textContent = '';

    if (!ids.length) {
      root.appendChild(el('div', { style: {
        padding: '14px', textAlign: 'center', color: '#666',
        border: '1px dashed #ccc', borderRadius: '6px'
      } }, [
        el('div', { style: { fontSize: '15px', marginBottom: '4px' }, text: 'Room Light Group' }),
        el('div', { text: 'Configure this widget — bind one or more lights.' })
      ]));
      sdk.log('info', 'light-group initialized (unbound)');
      return;
    }

    var header = el('div', { style: {
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px'
    } });
    header.appendChild(el('div', { style: { fontWeight: '600', fontSize: '14px' },
      text: 'Room Light Group (' + ids.length + ')' }));

    var masterOn = false;
    var masterBtn = el('button', { style: {
      cursor: 'pointer', border: '1px solid ' + accent, borderRadius: '14px',
      padding: '4px 14px', font: 'inherit', color: '#fff', background: accent
    }, type: 'button', text: 'All Off' });

    function renderMaster() {
      masterBtn.textContent = masterOn ? 'All Off' : 'All On';
      masterBtn.style.background = masterOn ? accent : '#fff';
      masterBtn.style.color = masterOn ? '#fff' : accent;
    }

    masterBtn.addEventListener('click', function () {
      var target = !masterOn;
      ids.forEach(function (id) {
        sdk.callAction(id, 'light.isOn', target)['catch'](function (err) {
          sdk.log('warn', 'light.isOn failed for ' + id + ': ' + err);
        });
      });
    });
    header.appendChild(masterBtn);
    root.appendChild(header);

    var brightRow = el('div', { style: { marginBottom: '10px' } });
    var brightLabel = el('div', { style: {
      display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: '#444'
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

    slider.addEventListener('input', function () {
      brightVal.textContent = slider.value + '%';
    });
    slider.addEventListener('change', function () {
      var pct = clampPct(parseInt(slider.value, 10));
      ids.forEach(function (id) {
        sdk.callAction(id, 'light.brightness', {
          'light.brightness': pct,
          'light.transition': transition
        })['catch'](function () {
          sdk.callAction(id, 'light.brightness', pct)['catch'](function (err) {
            sdk.log('warn', 'light.brightness failed for ' + id + ': ' + err);
          });
        });
      });
    });
    brightRow.appendChild(slider);
    root.appendChild(brightRow);

    function presetChip(label, kelvin, swatch) {
      return el('button', {
        type: 'button',
        style: {
          cursor: 'pointer', border: '1px solid #ddd', borderRadius: '14px',
          padding: '4px 12px', font: 'inherit', background: '#fff', color: '#333',
          display: 'inline-flex', alignItems: 'center', gap: '6px'
        },
        onClick: function () {
          ids.forEach(function (id) {
            sdk.callAction(id, 'light.colorTemperature', kelvin)['catch'](function (err) {
              sdk.log('warn', 'light.colorTemperature failed for ' + id + ': ' + err);
            });
          });
        }
      }, [
        el('span', { style: {
          width: '10px', height: '10px', borderRadius: '50%', background: swatch, display: 'inline-block'
        } }),
        label
      ]);
    }

    var presetRow = el('div', { style: { display: 'flex', gap: '8px', marginBottom: '12px' } }, [
      presetChip('Warm', WARM_KELVIN, '#ffb46b'),
      presetChip('Cool', COOL_KELVIN, '#bcd8ff')
    ]);
    root.appendChild(presetRow);

    var listWrap = el('div', { style: {
      borderTop: '1px solid #eee', paddingTop: '8px',
      display: 'flex', flexDirection: 'column', gap: '6px'
    } });

    var lights = ids.map(function (id, i) {
      var dot = el('span', { style: {
        width: '8px', height: '8px', borderRadius: '50%', background: '#ccc', display: 'inline-block'
      } });
      var name = el('span', { style: { flex: '1', color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        text: 'Light ' + (i + 1) });
      var pctText = el('span', { style: { color: '#666', fontVariantNumeric: 'tabular-nums' }, text: '—' });

      var row = el('div', { style: {
        display: 'flex', alignItems: 'center', gap: '8px'
      } }, [dot, name, pctText]);
      listWrap.appendChild(row);

      return { id: id, on: false, dot: dot, pctText: pctText };
    });
    root.appendChild(listWrap);

    function recomputeMaster() {
      masterOn = lights.some(function (l) { return l.on; });
      renderMaster();
    }
    renderMaster();

    lights.forEach(function (l) {
      sdk.subscribe(l.id, 'light.isOn', function (on) {
        if (typeof on !== 'boolean') return;
        l.on = on;
        l.dot.style.background = l.on ? accent : '#ccc';
        recomputeMaster();
      });
      sdk.subscribe(l.id, 'light.brightness', function (brightness) {
        if (typeof brightness !== 'number' || !isFinite(brightness)) return;
        l.pctText.textContent = fmt(clampPct(brightness)) + '%';
      });
    });

    sdk.log('info', 'light-group initialized (' + ids.length + ' light(s))');
  });
})();
