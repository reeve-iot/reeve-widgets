# Reeve widgets

The official custom dashboard widgets for [Reeve](https://github.com/reeve-iot/reeve). Each widget is a small,
framework-free JavaScript bundle that runs in a sandboxed iframe on the Reeve dashboard and talks to the host
through the widget API (`window.reeve`). They need a Reeve that provides Reeve SDK 1.20.0 or later. On an older
Reeve each widget shows one line that says so.

Documentation and the product overview: [reeve-iot.dev](https://reeve-iot.dev).

| Widget | Category | What it shows |
|---|---|---|
| `energy-monitor` | `energy` | Live power draw, a sparkline of up to the last 24 hours of power, voltage, current and the energy used in the last 24 hours. Extra meters can be summed in. |
| `light-group` | `device-controls` | Master on/off, one brightness slider for every light, warm and cool presets, an accent tint, and a status row per light. |
| `climate-comfort` | `device-controls` | Current temperature and humidity, a setpoint with +/- controls, and a heat / cool / auto / off mode switch. |
| `media-remote` | `device-controls` | Title, artist and playback state, previous / play-pause / next, and a volume slider. |
| `covers-blinds` | `device-controls` | Position, open / stop / close and a position slider per cover. |
| `safety-board` | `status` | Alarm panel with two-tap arm and disarm, and door lock, contact, presence, smoke, CO, gas, leak and CO2 tiles that show an alert when any bound device reports one. |

A device is shown by its name. One that is offline, missing, not reporting or not readable is shown as such, without
an old value, and its controls are disabled, as they are for a viewer who may not control it.

The widgets also serve as worked examples for widget authors: between them they use every method of the API
(`connect`, `watch`, `act`, `query`, `log`).

## Layout

```text
shared/
  parts.js            the code the widgets share, added to every bundle
widgets/<id>/
  widget.json         the widget manifest: id, version, display name, config schema, data bindings
  widget.js           the widget itself, one IIFE in plain JavaScript
  reeve-widget.json   the manifest entry, generated from widget.json and the bundle
tools/
  generate.py         writes every reeve-widget.json
  validate.py         checks every widget against the Reeve widget contract
  smoke_test.mjs      runs every bundle against the mock of the widget API and a minimal DOM
  pack.py             builds dist/<id>-<version>.layer.tar, the layer that is published
```

## Quickstart

You need Python 3 and Node.js (the version in [.nvmrc](.nvmrc)). The tests need one development dependency,
[`@reeve-iot/widget-sdk`](https://www.npmjs.com/package/@reeve-iot/widget-sdk); the widgets ship without any.

```bash
python3 tools/generate.py      # regenerate every reeve-widget.json
python3 tools/validate.py      # check manifests, checksums and bundle syntax
npm ci --ignore-scripts        # the mock of the widget API, for the tests
node tools/smoke_test.mjs      # run every widget against that mock
python3 tools/pack.py          # build the layer tars into dist/
```

## How Reeve installs the widgets

Each widget is published as its own OCI artifact, `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`. The official
resource index, [reeve-iot/reeve-index](https://github.com/reeve-iot/reeve-index), lists every widget with the
version to install. A Reeve host syncs that index, pulls the listed version of each widget and offers it in the
widget gallery. A newer tag in the registry is not installed until the index lists it.

The widget API, the sandbox and the manifest format are documented in the Reeve repository:
[docs/reference/custom-widgets.md](https://github.com/reeve-iot/reeve/blob/main/docs/reference/custom-widgets.md).

## Documentation

- [Architecture](docs/architecture/README.md): how a widget runs, how it is packaged, and the rules every widget
  follows.
- [Operations](docs/operations/README.md): the manifest reference, validation, CI and publishing.
- [FAQ](docs/faq.md): known problems and common questions.
- [Contributing](CONTRIBUTING.md): building, testing, adding a widget and releasing.

## Licence

MIT, see [LICENSE](LICENSE).
