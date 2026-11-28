# FAQ

## Known problems

### A widget shows a dash or never updates

Cause: the widget subscribes to a vendor key (`power`, `position`, `media_title`, `volume`, `local_temperature`).
The host reads the device's canonical state first. For a key with no canonical value it falls back to the field of
the same name in the device's raw payload, which differs between integrations, so a vendor key shows nothing on most
devices and an untyped value on others.

Fix: subscribe with the canonical dotted key (`sensor.power`, `cover.position`, `mediaplayer.mediaTitle`,
`mediaplayer.volume`, `climate.currentTemperature`).

### Every action and subscription on a device is denied

Cause: the device id came from a `device-id` field in `configSchema` instead of a `Device` or `DeviceList` data
binding. The host allows calls only on devices bound to the widget.

Fix: declare a data binding for the device and read its id from `config[bindingName]`.

### CI fails with "A reeve-widget.json is out of date"

Cause: `widget.json` or a bundle file changed without regenerating the manifest entry.

Fix: run `python3 tools/generate.py`, review the diff and commit it with the change. `validate.py` reports the same
problem as "reeve-widget.json is out of date".

### `generate.py` reports that a file "is not allowed"

Cause: the widget directory holds a file other than `widget.json`, `reeve-widget.json` and `.js` bundles. The host
runs every bundle file as a script, so images, styles or data files cannot be shipped.

Fix: remove the file. Inline styles in JavaScript and embed small data in the bundle.

### `validate.py` reports an unknown category, capability or binding type

Cause: the value is not in the allowed set. Categories: `charts`, `device-controls`, `energy`, `presence`, `status`,
`other`. Capabilities: `realtime`, `history-query`, `action-execute`. Binding types: `Device`, `DeviceList`, `Room`,
`UtilityMeter`, `Scene`, `Number`, `String`.

Fix: use one of the listed values in `widget.json`.

### The smoke test fails for one widget

Cause: the bundle threw against the mock SDK, did not render a delivered value, did not call `subscribe`,
`queryHistory` or `callAction` where its capabilities say it should, used a key that is not canonical, or threw with
an empty config.

Fix: read the failing widget's line in the output. A widget must survive both a bound and an empty config.

### A brightness change is lost on some lights

Cause: canonical commands are atomic. If a light cannot control `light.transition`, a composite write of brightness
plus transition is rejected as a whole.

Fix: write a plain brightness command when the composite write is rejected, as `light-group` does.

### A kWh figure is off by a factor of 1000

Cause: canonical energy is in watt-hours.

Fix: divide by 1000 for a kWh display.

### The energy monitor sparkline says "Last 3h" instead of "Last 24h"

Cause: the sparkline caption states the span its samples cover, and that span can be shorter than a day for two
reasons. A history request returns at most the newest 1000 samples, so a meter that reports more often than about
every 86 seconds fills them with less than a day. Reeve also stores a sample only when the value changes, so a device
that was steady or off for part of the day has no samples for that part. A device with no samples in the last
24 hours shows "No power history yet". "History unavailable" means the host rejected the history request, and the
widget log has the host's message.

Fix: none needed. The sparkline is correct for the span shown.

### The energy monitor shows "—" for the last 24 hours of energy

Cause: the energy figure is the current counter minus the newest counter sample that is between 24 hours and 8 days
old. The widget shows "—" when:

- the device reports no energy counter, so there is no live value;
- the counter is younger than 24 hours, or reported nothing between 24 hours and 8 days ago, for example because it
  has not changed for more than a week;
- the first request for that older sample was rejected. The widget log has the host's message.

Fix: a device with no energy counter never shows the figure. For a young or idle counter the figure appears once it
has a sample from that range. After a rejected request the widget asks again every 15 minutes.

### `confirm()` or `alert()` does nothing

Cause: the widget iframe is sandboxed without `allow-modals`.

Fix: use an inline control. For a safety-critical action use a two-step tap, as `safety-board` does.

### The release skipped a widget

Cause: that widget's version is already on `ghcr.io`. A published version is never pushed again.

Fix: bump `version` in `widget.json`, run `python3 tools/generate.py`, commit, and push a new tag.

### A Reeve host cannot pull a widget from `ghcr.io`

Cause: the package on `ghcr.io` is private. New packages start private.

Fix: make the package public in its package settings.

## Questions

### Why does the safety board show one tile per sensor type, not per device?

It is an overview board. Each tile combines every bound sensor device: it keeps the latest value from each device and
shows the most severe one, so one device reporting smoke keeps the smoke tile on "Smoke!" while the others report
clear.

### Why does a room binding only show an id?

The SDK has no operation to list rooms or activate scenes, so a `Room` or `Scene` binding gives a widget the bound id
and nothing more.

### Do I need to bump the version when I change a widget?

Yes, change `version` in `widget.json` for any change that should reach users. The release publishes only versions
that are not yet on `ghcr.io`, and hosts install the version the index lists.

### Is the manifest `checksum` an integrity check?

No. Reeve requires the field but does not verify it. The host verifies the OCI layer digest when it pulls a widget.
