# Changelog

All notable changes to the Reeve widgets are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and every widget uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). A release tag publishes every widget version that is not
yet published.

## [Unreleased]

### Fixed

- `energy-monitor` 1.0.1: a failure while drawing the sparkline is logged and shows "History unavailable" instead of
  an unhandled promise rejection.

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

[1.0.0]: https://github.com/reeve-iot/reeve-widgets/releases/tag/v1.0.0
