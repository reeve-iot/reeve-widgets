# Architecture

## Purpose and scope

This repository holds the official custom dashboard widgets for Reeve, the tools that generate and check their
manifests, and the packaging that turns each widget into an OCI artifact. A widget is a manifest plus a bundle of
JavaScript files: the shared code and the widget's own file. There is no server, framework or build step.

## Context

- The Reeve platform, [reeve-iot/reeve](https://github.com/reeve-iot/reeve), hosts the dashboard. It renders each
  widget in a sandboxed iframe, provides the Widget SDK and owns the manifest contract. The contract is documented in
  [docs/reference/custom-widgets.md](https://github.com/reeve-iot/reeve/blob/main/docs/reference/custom-widgets.md)
  of that repository.
- The official resource index, [reeve-iot/reeve-index](https://github.com/reeve-iot/reeve-index), lists each widget
  as a `widget` entry with `source: oci`, a reference `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>` and the
  version to install. A host syncs that version, not the newest tag in the registry.
- The GitHub container registry (`ghcr.io`) holds one OCI repository per widget.

## Building blocks

| Part | Role |
|---|---|
| `widgets/<id>/widget.json` | The widget manifest: id, version, display name, author, category, entry file, config schema, data bindings, capabilities, minimum SDK version, tags |
| `shared/parts.js` | The code the widgets share, one IIFE that puts `window.widgetParts` on the page. Part of every bundle |
| `widgets/<id>/widget.js` | The widget itself, the entry of the bundle. Plain JavaScript in one IIFE, using only `window.reeve`, `window.widgetParts` and the DOM |
| `widgets/<id>/reeve-widget.json` | The generated manifest entry, published as the OCI config blob |
| `tools/generate.py` | Writes `reeve-widget.json` for every widget |
| `tools/validate.py` | Checks every widget against the Reeve widget contract |
| `tools/smoke_test.mjs` | Runs every bundle against the mock of the widget API and a minimal DOM |
| `tools/pack.py` | Builds the deterministic layer tar of every widget |
| `.github/workflows/ci.yml` | Runs the checks on every push to `main` and every pull request |
| `.github/workflows/release.yml` | On a `vX.Y.Z` tag: runs the checks, pushes every widget version not yet on `ghcr.io`, creates the GitHub Release |

## Runtime model

The dashboard serves a runtime page that provides `window.reeve` and then loads every file listed in `bundleFiles`, in
list order, as an inline script. The page runs in an iframe with `sandbox="allow-scripts"` and a content security
policy that allows only those scripts and inline styles. A widget therefore cannot load images, fonts or other scripts,
and it mounts into `<div id="root">`.

Each file is a classic script of its own, and all of them run in that one page. `bundleFiles` lists the files of
`shared/` before the widget's own files, so `window.widgetParts` exists when the widget's file runs. A shared file is
kept only in `shared/`; the tools read it from there into the checksum and the layer of every widget.

The bundle calls `window.reeve.connect()` once, through `window.widgetParts.connect`. The data-binding selections made
in the dashboard are merged into the configuration by binding name, so a bound device id is
`widget.config[bindingName]`. The widget then calls `watch` for a device, `query` for history and `act` to control a
device. The host checks every call against the widget's declared capabilities and its `Device` and `DeviceList`
bindings.

`watch` delivers a snapshot: `loading`, `ready`, `missing` or `failed`. A ready snapshot holds the device's name, room,
availability, whether it is silent, whether the viewer may control it, its capabilities and its values by canonical
key, and says whether the values are stale because the connection to Reeve is down. A value is typed by its capability:
a toggle is a boolean, a number is a number, and an enum or text value is a string token such as `disarmed` or
`playing`. A key without a value is absent. `act` and `query` reject with an `Error` whose message is text for people.

## Packaging

Every `widgets/<id>/` becomes one OCI artifact, `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`:

- The config blob is `reeve-widget.json`, media type `application/vnd.reeve.widget.config.v1+json`.
- The single layer is a flat tar of `widget.json` followed by the bundle files, media type
  `application/vnd.reeve.widget.layer.v1.tar`.

`tools/pack.py` builds the layer deterministically (`widget.json` first, then the bundle files in `bundleFiles`
order, owner 0, modification time 0), so the same sources always give the same layer digest. The host verifies the
layer digest when it pulls, and an index entry can pin the manifest digest of the version it lists. For that reason
a published version is never pushed again: the release workflow skips every version that is already on `ghcr.io`.

The `checksum` in `reeve-widget.json` is the sha256 of the bundle files in `bundleFiles` order. The host computes it
again when it syncs the widget, and marks an entry whose files do not match as tampered, which blocks the install.

## Rules

Every widget follows the rules below. `tools/validate.py` and `tools/smoke_test.mjs` check most of them.

A widget uses canonical dotted keys, such as `light.brightness`, `cover.position`, `climate.targetTemperature` or
`mediaplayer.state`. A vendor key such as `power` or `position` is not among a device's values.

A widget watches and controls only devices that come from its `Device` and `DeviceList` bindings. The host refuses
every call on any other device, including an id typed into a `device-id` config field.

Where `window.reeve` is missing, a widget shows "This widget needs a newer version of Reeve." and does nothing else.

A widget shows a device by its name. For a device that is loading, not found, failed to load, offline, not reporting,
or whose values are stale, it says so instead of showing a value. A key without a value shows as "—" or as unknown,
never as a value of its own. A control is enabled only when the device lists the capability as controllable, the value
is among its tokens and within its range, the viewer may control the device and nothing above is wrong with it.
`light-group` sends a command only to the lights that can take it. Its brightness slider shows the average that those
lights report.

A control that moves at once, such as a slider or a setpoint, keeps the wanted value while `act` is pending, also while
the resident is being asked to confirm. It goes back to what the device reports when `act` rejects, and when `act` has
resolved and no new value arrived within ten seconds, because `watch` calls only when something changed. A report of
a value that the widget sent earlier, with a later command still on the way, does not take the wanted value back.

A slider follows the device again when the pointer is released or the slider loses focus, also after a drag that ends
where it began, and it sends nothing once it is disabled.

When a value can live under two keys, the widget reads both and uses whichever the device reports: `energy-monitor`
reads `sensor.power` and `outlet.power.power`, and `safety-board` reads `gasdetector.gasDetected` and
`sensor.gasDetected` for gas and `sensor.occupancyDetected` and `sensor.presenceDetected` for presence.
`energy-monitor` shows no total while its main meter gives no reading. While an extra meter gives none, it shows the
sum of the others and names the meter it left out.

Units follow the canonical contract. Canonical energy is in watt-hours, so a kWh display divides by 1000.

A composite command is rejected as a whole when the device cannot control one of its parts. `light-group` therefore
adds `light.transition` to a brightness command only for a light that lists it, so each change is one command per
light, and a critical light asks once. The brightness is kept within each light's own range.

Arming or disarming the alarm on `safety-board` takes two taps. The first tap turns the button into "Confirm Arm
away?", "Confirm Arm home?" or "Confirm Disarm?" for three seconds, and only a second tap in that time sends the
command. The host adds its own confirmation for writes to critical capabilities. The sandbox blocks `alert`,
`confirm` and `prompt`, so every confirmation in a widget is inline. The smoke test checks the two-tap gate.

With nothing bound, a widget shows a hint to configure it and does not throw.

A widget never sets `color-scheme`: Reeve sets it on the frame to the theme of the dashboard, before `connect()`
resolves and again when the resident switches it. The widget colours with `light-dark()` or system colours and gives
its root no opaque background, so the dashboard card shows through in both themes. A tint is mixed with `transparent`.

A `Room` or `Scene` binding gives the widget an id and nothing more, because the API has no operation to read rooms
or activate a scene. `safety-board` shows the name of its monitored room when one of its bound devices is in that
room, and nothing otherwise.

`safety-board` combines every bound sensor device. A tile shows the most severe state any device gives. From most to
least severe: an alert such as "Smoke!" or "Unlocked", a detector that reports a fault or the end of its life, an
informational state such as "Occupied" or "Locking…", a state
that is not known, and a normal state such as "Clear" or "Locked". A device that is offline, not reporting, not found,
of unknown availability or without a value counts as not known, so it keeps its tiles off the normal state. An alert
that such a device reported last stays, marked "(last known)". Between CO2 readings in the same band it shows the
highest. A tile that is not in a normal state names the device. Beside an informational state or a fault it also names
the devices whose state is not known. A tile with no sensor says "No sensor".

Reeve sends no capabilities and no values for a device that is offline when the dashboard loads. The board then places
it by its type: a `Lock` on the lock tile, a `SmokeCoDetector` on smoke and CO, a `GasDetector` on gas, and a `Sensor`
on contact, presence, gas, leak and CO2. Those tiles name it and show no normal state. A device of another type has no
tile. When a bound device is not found, failed to load or has no known type, the board names it above the tiles and no
tile shows a normal state.

A widget directory holds only `widget.json`, `reeve-widget.json` and `.js` files, and `shared/` only `.js` files, all
with flat names and each at most 1 MiB. A widget's file never has the name of a shared one.

`reeve-widget.json` is generated. After any edit of `widget.json`, a widget's file or a shared file, run
`tools/generate.py` and commit the result. CI fails when a generated file differs from the committed one or is not
committed.
