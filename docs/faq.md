# FAQ

## Known problems

### A widget says "This widget needs a newer version of Reeve."

Cause: the Reeve it runs on provides no `window.reeve`.

Fix: upgrade Reeve to a release that provides Reeve SDK 1.20.0 or later.

### A widget shows a dash or never shows a value

Cause: the device has no value for the key the widget reads. A vendor key (`power`, `position`, `media_title`,
`volume`, `local_temperature`) is never among a device's values.

Fix: read the canonical dotted key (`sensor.power`, `cover.position`, `mediaplayer.mediaTitle`, `mediaplayer.volume`,
`climate.currentTemperature`).

### A control jumps back after a few seconds

Cause: the device reported no new value within ten seconds after the command was sent, so the widget shows what it last
reported.

Fix: check that the device is reachable and that it applied the command.

### The safety board says "Unknown" on every tile

Cause: a bound device is deleted or could not be read, or it is offline or not reporting and of unknown type. The board
cannot tell which tiles it belongs to, and names it above the tiles.

Fix: remove a deleted device from the widget's settings. Otherwise bring the device back online.

### Every command and watch on a device is denied

Cause: the device id came from a `device-id` field in `configSchema` instead of a `Device` or `DeviceList` data
binding. The host allows calls only on devices bound to the widget.

Fix: declare a data binding for the device and read its id from `widget.config[bindingName]`.

### CI fails with "A reeve-widget.json is out of date"

Cause: `widget.json`, a widget's file or a file in `shared/` changed without regenerating the manifest entry.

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

Cause: a check of that widget's behaviour failed against the mock of the widget API. The line names the widget and the
check.

Fix: read that line. If `@reeve-iot/widget-sdk/testing` cannot be found, run `npm ci --ignore-scripts`.

### A control is greyed out

Cause: the device cannot do what the control does, for example a light without colour temperature or a player that takes
no commands, or it is offline, not reporting or deleted, or you may not control it.

Fix: check the device's capabilities and state on its own page, and your access to it.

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

It is an overview board. Each tile combines every bound sensor device and shows the most severe state, so one device
reporting smoke keeps the smoke tile on "Smoke!" while the others report clear.

### Why does a room binding only show an id?

The API has no operation to read rooms or activate scenes, so a `Room` or `Scene` binding gives a widget the bound id
and nothing more. `safety-board` takes the room's name from a bound device in that room.

### Do I need to bump the version when I change a widget?

Yes, change `version` in `widget.json` for any change that should reach users. The release publishes only versions
that are not yet on `ghcr.io`, and hosts install the version the index lists.

### Is the manifest `checksum` an integrity check?

No. Reeve requires the field but does not verify it. The host verifies the OCI layer digest when it pulls a widget.
