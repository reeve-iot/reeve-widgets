# Operations

This page is the reference for the widget manifests, the checks that run on them, and how the widgets are published
and reach a Reeve host.

## Requirements

- Python 3 and Node.js (the major version in [.nvmrc](../../.nvmrc)) to generate, check and pack the widgets. The
  tools use only the standard libraries of both.
- A Reeve that provides Reeve SDK 1.20.0 or later to run them.

## Widget manifest (`widget.json`)

Reeve requires only `id`, `version` and `displayName`. `tools/validate.py` also requires `entry`, `dataBindings` and
`capabilities` for every widget in this repository.

| Field | Reeve | `validate.py` | Meaning |
|---|---|---|---|
| `id` | required | required | Widget id. Equal to the directory name, and the name of the OCI repository |
| `version` | required | required | SemVer 2.0.0 version without build metadata (`1.0.0`, `1.1.0-rc.1`). It is also the OCI tag |
| `displayName` | required | required | Name shown in the gallery |
| `author` | optional | optional | Author shown in the gallery |
| `description` | optional | optional | Gallery text |
| `category` | optional | optional | Gallery category. `validate.py` accepts `charts`, `device-controls`, `energy`, `presence`, `status` and `other` |
| `entry` | optional | required | The main bundle file, `widget.js`. It must be one of the files in the widget directory |
| `configSchema` | optional | optional | JSON Schema (draft 7) of the per-instance settings. The root must be `"type": "object"`. The host renders a form from it, with pickers for the formats `device-id`, `room-id`, `color` and `duration` (seconds) |
| `dataBindings` | optional | required | Array of `{ name, type, required, capability? }`. `type` is one of `Device`, `DeviceList`, `Room`, `UtilityMeter`, `Scene`, `Number`, `String`. The selection is merged into the config as `config[name]`; a `DeviceList` selection is an array of device ids |
| `capabilities` | optional | required, non-empty | Subset of `realtime`, `history-query`, `action-execute`. The host refuses `watch`, `query` or `act` without the matching capability |
| `minSdkVersion` | optional | required | Lowest Reeve SDK version the widget needs. It gives the widget `window.reeve`. A Reeve that checks it refuses to install or update to the widget when its SDK is older or of another major version. An older Reeve does not, see [Upgrading](#upgrading) |
| `minBackendVersion` | optional | refused | May not stand beside `minSdkVersion` |
| `tags` | optional | optional | Gallery tags. When absent, the generated entry uses the category |

The `capability` of a `Device` or `DeviceList` binding limits the device picker to devices that expose that canonical
key. For a number key the picker also offers devices with any number key in the same unit: `sensor.power` (watts)
also offers outlets that report `outlet.power.power`, `climate.targetTemperature` (degrees Celsius) on
`climate-comfort` also offers every device with a Celsius key, such as a temperature sensor, and `cover.position`
(percent) also offers every other device with a percentage, such as a dimmable light or a humidity sensor. A binding
without `capability` offers every device.

### Manifest entry (`reeve-widget.json`)

`tools/generate.py` writes this file from `widget.json` and the contents of the widget directory and `shared/`. Never
edit it by hand.

| Field | Value |
|---|---|
| `id`, `version` | Copied from `widget.json` |
| `name` | `displayName` from `widget.json` |
| `manifestFile` | `widget.json` |
| `bundleFiles` | Every `.js` file in `shared/`, then every `.js` file in the widget directory, each group sorted by name. Reeve runs them in this order |
| `checksum` | `sha256:` and the sha256 of the bundle files in `bundleFiles` order. Reeve verifies it when it syncs the widget |
| `tags`, `author`, `description` | Copied from `widget.json` when present |

A widget directory may hold only `widget.json`, `reeve-widget.json` and `.js` files, and `shared/` only `.js` files.
`generate.py` refuses any other file, because the host runs every bundle file as a script, and a widget file with the
name of a shared one.

## Validation

`python3 tools/validate.py` checks every widget, reports every problem it finds and exits non-zero when there is
one. Node.js must be installed, because it runs `node --check` on every bundle file.

In `widget.json` it checks:

- the file is valid JSON with the fields `validate.py` requires;
- the id equals the directory name and the version is SemVer without build metadata;
- the category, capabilities and binding types are in their allowed sets;
- `minSdkVersion` is SemVer, and `minBackendVersion` is absent;
- `configSchema` has an object root, and `entry` is one of the bundle files that `reeve-widget.json` lists.

In `reeve-widget.json` it checks:

- the required fields are present, with the same id and version as `widget.json` and `manifestFile` set to
  `widget.json`;
- every bundle file ends in `.js`, exists, has a flat name and is at most 1 MiB;
- the file is exactly what `tools/generate.py` would write now, so a stale checksum fails.

Across all widgets it checks that widget ids are unique.

`node tools/smoke_test.mjs` loads each widget's files in the order of `bundleFiles`, freshly for every run, against a
minimal DOM, fake timers and `createMockReeve` from `@reeve-iot/widget-sdk/testing`, which refuses what Reeve refuses.
A widget without a case in the test fails it. It checks that every widget:

- shows its one line where `window.reeve` is missing, and a configure hint with nothing bound;
- renders its first values, also when the first snapshot is already ready, and a later change;
- sends the expected command from its controls, and only on the second tap for the alarm;
- keeps a control where it was moved while a command waits for its answer, and puts it back after a refused command and
  after a sent command that brings no new value;
- shows a device that is offline, not reporting, missing or failed as such, without its old value, and a lost
  connection too;
- disables its controls for an offline or deleted device and for a viewer who may not control it;
- leaves `color-scheme` as Reeve set it, in both themes, and does not cover the dashboard card with a background of its own.

It also checks single widgets:

- every slider follows the device again after a drag that ends where it began, and sends nothing once disabled;
- quick presses on `climate-comfort` and on the volume buttons of `media-remote` lose no step;
- `safety-board` does not read a faulty or worn out detector as clear, and names a sensor that stopped reporting beside
  an informational reading;
- `light-group` keeps the brightness within each light's range, and the active "Off" of `climate-comfort` has a contrast
  of at least 4.5;
- `safety-board` never shows a normal state for a sensor without a value, offline, silent, of unknown availability or
  never found, keeps an alert another sensor does not share, and keeps the lock tile off "Locked" while one lock is
  unknown;
- `safety-board` places a device that was offline at load by its type, and asks for the widget settings only for a
  missing device;
- every widget with controls disables what the device cannot do;
- `light-group` sends one brightness command per light, with a fade only where the light has one, sends nothing more
  after a declined one, follows the reported brightness, and leaves an offline light out of a command;
- `energy-monitor` shows no total of the other meters when the main meter is gone;
- `climate-comfort` and `media-remote` show no value that was not reported;
- `energy-monitor` leaves out an extra meter that gives no reading and names it, with the high-draw warning kept;
- `energy-monitor` sends one history request per power key, for the last 24 hours with a limit of 1000, and none for
  an energy key before it has a live value. Once it does, the widget sends one request for that key, for the newest
  sample that is between 24 hours and 8 days old, and repeats it every 15 minutes;
- `energy-monitor` draws 48 points and captions them "Last 24h" when the samples cover the whole day, says "Last 2h"
  when the 1000 returned samples cover only the last 2 hours, and shows "History unavailable" when the request is
  rejected;
- `energy-monitor` shows the counter minus the newest sample from before the last 24 hours as the energy of the last
  24 hours, shows "—" when there is no live counter or no sample in that range, and keeps the figure when a later
  request for it is rejected.

`python3 tools/pack.py` writes `dist/<id>-<version>.layer.tar` for every widget. Inspect one with `tar -tvf`.

## CI

`.github/workflows/ci.yml` runs on every push to `main` and every pull request. It regenerates the manifest entries
and fails when that changes or adds a file under `widgets/`, then runs `validate.py`, `npm ci --ignore-scripts`, the
smoke test and `pack.py`.

## Publishing

Pushing a tag `vX.Y.Z`, three numbers with no suffix, runs `.github/workflows/release.yml`. Other tags start no
release.

1. `build` runs the same checks as CI, packs the layers and extracts the tag's section from `CHANGELOG.md`. A tag
   without a matching section fails here, before anything is pushed.
2. `publish` pushes each widget whose version is not yet on `ghcr.io` as
   `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`, with `reeve-widget.json` as the config blob and the layer tar
   as the only layer. A version that already exists is skipped with a message and is never overwritten. The job
   summary lists the id, version and manifest digest of every widget.
3. `github-release` creates the GitHub Release with that section as its notes.

A widget version reaches Reeve hosts once the official index
[reeve-iot/reeve-index](https://github.com/reeve-iot/reeve-index) lists it. The index entry names the reference and
the version, and can pin the manifest digest from the release summary. A host refuses to sync a version whose
manifest digest differs from the pinned one, which is why a published version is never pushed again.

A new package on `ghcr.io` starts private. Make each widget package public once, or Reeve hosts cannot pull it
without credentials.

## Upgrading

An older Reeve without the SDK check does not refuse a 2.0.0 widget. It offers the update, installs it, and every
such widget then shows only "This widget needs a newer version of Reeve." until Reeve is updated.

A new widget version is a new OCI tag. A host offers it after the index lists it and the next sync of the index has
run. Installed widgets keep running their installed copy until an administrator updates them from the Installed
page of the widget gallery.

## Troubleshooting

See the [FAQ](../faq.md).
