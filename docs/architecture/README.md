# Architecture

## Purpose and scope

This repository holds the official custom dashboard widgets for Reeve, the tools that generate and check their
manifests, and the packaging that turns each widget into an OCI artifact. A widget is one JavaScript file plus a
manifest. There is no server, framework or build step.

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
| `widgets/<id>/widget.json` | The widget manifest: id, version, display name, author, category, entry file, config schema, data bindings, capabilities, minimum backend version, tags |
| `widgets/<id>/widget.js` | The bundle. Plain JavaScript in one IIFE, using only `window.ReeveWidgetSDK` and the DOM |
| `widgets/<id>/reeve-widget.json` | The generated manifest entry, published as the OCI config blob |
| `tools/generate.py` | Writes `reeve-widget.json` for every widget |
| `tools/validate.py` | Checks every widget against the Reeve widget contract |
| `tools/smoke_test.mjs` | Runs every bundle against a mock SDK and a minimal DOM |
| `tools/pack.py` | Builds the deterministic layer tar of every widget |
| `.github/workflows/ci.yml` | Runs the checks on every push to `main` and every pull request |
| `.github/workflows/release.yml` | On a `vX.Y.Z` tag: runs the checks, pushes every widget version not yet on `ghcr.io`, creates the GitHub Release |

## Runtime model

The dashboard serves a runtime page that loads the SDK and then every file listed in `bundleFiles`, in list order,
as an inline script. The page runs in an iframe with `sandbox="allow-scripts"` and a content security policy that
allows only those scripts and inline styles. A widget therefore cannot load images, fonts or other scripts, and it
mounts into `<div id="root">`.

The bundle reads its configuration in `onConfig`. The data-binding selections made in the dashboard are merged into
that configuration by binding name, so a bound device id is `config[bindingName]`. The widget then calls `subscribe`
for live values, `queryHistory` for history and `callAction` to control a device. The host checks every subscription
and every action against the widget's `Device` and `DeviceList` bindings.

The host delivers each live value already typed by its canonical capability kind: a toggle is a boolean, a number is
a number, and an enum or text value is a string token such as `disarmed` or `playing`. A rejected `callAction` or
`queryHistory` rejects with the host's error message as a string.

## Packaging

Every `widgets/<id>/` becomes one OCI artifact, `ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`:

- The config blob is `reeve-widget.json`, media type `application/vnd.reeve.widget.config.v1+json`.
- The single layer is a flat tar of `widget.json` followed by the bundle files, media type
  `application/vnd.reeve.widget.layer.v1.tar`.

`tools/pack.py` builds the layer deterministically (`widget.json` first, then the bundle files in `bundleFiles`
order, owner 0, modification time 0), so the same sources always give the same layer digest. The host verifies the
layer digest when it pulls, and an index entry can pin the manifest digest of the version it lists. For that reason
a published version is never pushed again: the release workflow skips every version that is already on `ghcr.io`.

The `checksum` in `reeve-widget.json` is the sha256 of the bundle files in `bundleFiles` order. The host requires the
field but does not verify it; the layer digest is what protects the bundle.

## Rules

Every widget follows the rules below. `tools/validate.py` and `tools/smoke_test.mjs` check most of them.

A widget uses canonical dotted keys for every `subscribe` and `callAction`, such as `light.brightness`,
`cover.position`, `climate.targetTemperature` or `mediaplayer.state`, and never calls `callAction` with the literal
key `action`. When a device has no canonical value for the key, the host falls back to the field of the same name
in the device's raw payload. That payload differs between integrations and is not typed, so a vendor key such as
`power` or `position` shows nothing on most devices and an untyped value on others.

A widget subscribes to and controls only devices that come from its `Device` and `DeviceList` bindings. The host
refuses every call on any other device, including an id typed into a `device-id` config field.

Subscription callbacks ignore null and absent updates, so a missing value never blanks a good one. When a value can
live under two keys, the widget subscribes to both and uses whichever the device reports: `energy-monitor` reads
`sensor.power` and `outlet.power.power`, and `safety-board` reads `gasdetector.gasDetected` and `sensor.gasDetected`
for gas and `sensor.occupancyDetected` and `sensor.presenceDetected` for presence.

Units follow the canonical contract. Canonical energy is in watt-hours, so a kWh display divides by 1000.

A composite command is rejected as a whole when the device cannot control one of its parts. `light-group` writes
brightness together with `light.transition` and, when that is rejected, writes the plain brightness so the change is
not lost.

Arming or disarming the alarm on `safety-board` takes two taps. The first tap turns the button into "Confirm Arm
away?", "Confirm Arm home?" or "Confirm Disarm?" for three seconds, and only a second tap in that time sends the
command. The host adds its own confirmation for writes to critical capabilities. The sandbox blocks `alert`,
`confirm` and `prompt`, so every confirmation in a widget is inline. The smoke test checks the two-tap gate.

With nothing bound, a widget shows a hint to configure it and does not throw.

A `Room` or `Scene` binding gives the widget an id and nothing more, because the SDK has no operation to list rooms
or activate a scene. `safety-board` shows its bound room as a label.

`safety-board` keeps the latest value of each key from each bound sensor device. A tile shows the most severe state
any device reports. From most to least severe: an alert such as "Smoke!" or "Unlocked", an informational state such as
"Occupied" or "Locking…", a state that is not known, such as "Unknown" or a token the widget does not recognise, and
a normal state such as "Clear" or "Locked". One lock that reports an unknown state therefore keeps the lock tile off
"Locked". Between CO2 readings in the same band it shows the highest. A tile shows "Waiting…" until a device reports
its key.

A widget directory holds only `widget.json`, `reeve-widget.json` and `.js` files, with flat names and each at most
1 MiB.

`reeve-widget.json` is generated. After any edit of `widget.json` or a bundle file, run `tools/generate.py` and commit
the result. CI fails when a generated file differs from the committed one or is not committed.
