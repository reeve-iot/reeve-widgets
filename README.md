# Reeve widgets

The official custom dashboard widgets for [Reeve](https://github.com/reeve-iot/reeve). Each widget is a small,
framework-free JavaScript bundle that runs in a sandboxed iframe on the Reeve dashboard and talks to the host
through the Widget SDK (`window.ReeveWidgetSDK`).

Documentation and the product overview: [reeve-iot.dev](https://reeve-iot.dev).

| Widget | Category | What it shows |
|---|---|---|
| `energy-monitor` | `energy` | Live power draw, a sparkline of up to the last 24 hours of power, voltage, current and the energy used in the last 24 hours. Extra meters can be summed in. |
| `light-group` | `device-controls` | Master on/off, one brightness slider for every light, warm and cool presets, an accent tint, and a status row per light. |
| `climate-comfort` | `device-controls` | Current temperature and humidity, a setpoint with +/- controls, and a heat / cool / auto / off mode switch. |
| `media-remote` | `device-controls` | Title, artist and playback state, previous / play-pause / next, and a volume slider. |
| `covers-blinds` | `device-controls` | Position, open / stop / close and a position slider per cover. |
| `safety-board` | `status` | Alarm panel with two-tap arm and disarm, and door lock, contact, presence, smoke, CO, gas, leak and CO2 tiles that show an alert when any bound device reports one. |

The widgets also serve as worked examples for widget authors: between them they use every SDK method
(`onConfig`, `subscribe`, `callAction`, `queryHistory`, `log`).

## Layout

```text
widgets/<id>/
  widget.json         the widget manifest: id, version, display name, config schema, data bindings
  widget.js           the bundle, one IIFE in plain JavaScript
  reeve-widget.json   the manifest entry, generated from widget.json and the bundle
tools/
  generate.py         writes every reeve-widget.json
  validate.py         checks every widget against the Reeve widget contract
  smoke_test.mjs      runs every widget.js against a mock SDK and DOM
  pack.py             builds dist/<id>-<version>.layer.tar, the layer that is published
```

## Quickstart

You need Python 3 and Node.js (the version in [.nvmrc](.nvmrc)). Nothing else is installed.

```bash
python3 tools/generate.py      # regenerate every reeve-widget.json
python3 tools/validate.py      # check manifests, checksums and bundle syntax
node tools/smoke_test.mjs      # run every widget against a mock SDK
python3 tools/pack.py          # build the layer tars into dist/
```

## How Reeve installs the widgets

Each widget is published as its own OCI artifact, `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`. The official
resource index, [reeve-iot/reeve-index](https://github.com/reeve-iot/reeve-index), lists every widget with the
version to install. A Reeve host syncs that index, pulls the listed version of each widget and offers it in the
widget gallery. A newer tag in the registry is not installed until the index lists it.

The SDK, the sandbox and the manifest format are documented in the Reeve repository:
[docs/reference/custom-widgets.md](https://github.com/reeve-iot/reeve/blob/main/docs/reference/custom-widgets.md).

## Documentation

- [Architecture](docs/architecture/README.md): how a widget runs, how it is packaged, and the rules every widget
  follows.
- [Operations](docs/operations/README.md): the manifest reference, validation, CI and publishing.
- [FAQ](docs/faq.md): known problems and common questions.
- [Contributing](CONTRIBUTING.md): building, testing, adding a widget and releasing.

## Licence

MIT, see [LICENSE](LICENSE).
