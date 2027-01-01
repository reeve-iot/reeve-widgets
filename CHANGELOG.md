# Changelog

All notable changes to the Reeve widgets are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and every widget uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). A release tag publishes every widget version that is not
yet published.

## [2.0.0] - 2027-01-01

### Changed

- Every widget is 2.0.0 and uses the widget API in `window.reeve`. It needs a Reeve that provides Reeve SDK 1.20.0 or
  later. An older Reeve still installs the update, and the widget shows only "This widget needs a newer version of
  Reeve." until Reeve is updated. Settings and bindings are unchanged.
- Devices are shown by their names.
- A device that is loading, offline, not reporting, missing or failed to load, and a lost connection, are shown as such
  instead of a value, and the controls are disabled. They are also disabled for a viewer who may not control the device.
- A control that the device cannot serve is disabled.
- `light-group` sends one brightness command per light, with the transition only to lights that support it, so a
  critical light asks for confirmation once. Its slider shows the brightness that the lights report.
- A control that moved goes back when the command is refused, or when no new value arrives within ten seconds after
  the command was sent. It stays while a confirmation is open.
- The widgets follow the light or dark theme that Reeve sets on their frame, and the dashboard card shows through them.
- `safety-board` shows "Clear", "Closed", "Dry" or "Locked" only when every sensor of that kind says so, names the
  device that does not, and shows the monitored room by name. A device that is offline when the dashboard loads holds
  back only the tiles of its type.
- `energy-monitor` shows no total while its main meter gives no reading. While an extra meter gives none, it shows the
  sum of the others and names the one it left out.
- `safety-board` shows a smoke, CO or gas detector that reports a fault or the end of its life, and names a sensor that
  stopped reporting beside an informational reading.
- Quick presses on the setpoint and volume buttons lose no step.
- `light-group` keeps the brightness within each light's range.

### Fixed

- `energy-monitor`: a failure while drawing the sparkline is logged and shows "History unavailable" instead of an
  unhandled promise rejection.

## [1.0.0] - 2026-11-28

### Added

- `energy-monitor` 1.0.0: live power draw with a sparkline of up to the last 24 hours of power, voltage, current,
  the energy used in the last 24 hours, and optional summing of extra meters.
- `light-group` 1.0.0: master on/off, one brightness slider for several lights with a transition time, warm and cool
  presets, an accent colour and per-light status.
- `climate-comfort` 1.0.0: current temperature and humidity, a setpoint with +/- controls, and a heat / cool / auto /
  off mode switch.
- `media-remote` 1.0.0: title, artist and playback state, transport controls and volume.
- `covers-blinds` 1.0.0: position, open / stop / close and a position slider per cover.
- `safety-board` 1.0.0: alarm panel with two-tap arm and disarm, and door lock, contact, presence, smoke, CO, gas,
  leak and CO2 tiles that combine every bound sensor device and show an alert when any of them reports one.

[2.0.0]: https://github.com/reeve-iot/reeve-widgets/releases/tag/v2.0.0
[1.0.0]: https://github.com/reeve-iot/reeve-widgets/releases/tag/v1.0.0
