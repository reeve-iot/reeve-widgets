# CLAUDE.md

This file guides Claude Code and contributors working in this repository. [README.md](README.md) introduces the
widgets, [CONTRIBUTING.md](CONTRIBUTING.md) covers building, adding a widget and releasing, and
[docs/architecture/README.md](docs/architecture/README.md) holds the rules every widget follows.

## What this repository is

The official custom dashboard widgets for Reeve: plain JavaScript bundles with manifests, and Python and Node tools that
generate, validate, smoke-test and pack them. The platform ([reeve-iot/reeve](https://github.com/reeve-iot/reeve))
renders each widget in a sandboxed iframe and owns the Widget SDK and the manifest contract. Each widget is published
as its own OCI artifact on `ghcr.io`, and the [resource index](https://github.com/reeve-iot/reeve-index) says which
version a host installs.

## Build and test

```bash
python3 tools/generate.py
python3 tools/validate.py
npm ci --ignore-scripts
node tools/smoke_test.mjs
python3 tools/pack.py
```

You need Python 3 and the Node.js version in `.nvmrc`. `npm ci --ignore-scripts` adds the one
development dependency, the mock of the widget API. CI runs the same commands and fails when `generate.py` changes or adds a file.

## Rules to read before changing code

- After any edit of a `widget.json`, a `widget.js` or a file in `shared/`, run `python3 tools/generate.py` and commit
  the regenerated `reeve-widget.json` files. Never edit them by hand.
- Code that several widgets need lives once in `shared/parts.js`, which the tools put into every bundle before the
  widget's own file. A change there changes every widget.
- Bump `version` in `widget.json` for a change that should reach users. A published version is never pushed again.
- A widget is one IIFE in plain JavaScript that uses only the DOM and `window.reeve`: no framework, no dependency,
  no build step.
- A widget shows no old or harmless value for a device that is offline, missing, not reporting or not readable.
- A widget never throws when nothing is bound, and a safety-critical action needs an inline two-step confirmation that
  the smoke test covers.
- Keep a widget's id, its directory name, stable: it names the OCI artifact `ghcr.io/reeve-iot/reeve-widgets/<id>`
  that the index lists and hosts install.

The other rules are in [docs/architecture/README.md](docs/architecture/README.md#rules).

## Engineering principles

Refuse rare cases instead of building mechanisms for them. The code does not have to survive every misuse: whoever
sets out to break an installation will manage it, and what matters is that the damage is noticed early and named in
plain words. Before adding a fallback, recovery path, retry, second check, compatibility shim or tolerant reader, ask
how often the case really occurs. If it is extremely rare, or only hand-crafted input reaches it, detect it, refuse it
with a clear error that says what the operator can do, and document the refusal. Stopping is a valid outcome; the
system does not have to recover from everything. When the choice is between a cheap detection with a refusal and heavy
machinery or a hopeful rescue, choose the refusal.

Source code carries no comments. Do not add any, including the explanatory comments a generated change tends to
carry: names, types and tests carry the meaning, and the documentation carries what code cannot show. The exceptions
are tool and compiler directives, documentation comments on the public API of published packages, and licence
headers of vendored files.

When review finds a serious defect, fix its cause and every other place that relies on the same assumption, not only
the line that showed it. When a plan disagrees with the code, the code wins.

Never claim a build or a test passed without the output that shows it. If you could not run something, say so.

## Tests

A test proves behaviour, never a value: assert what the code does, not that a constant holds its literal or that a
file contains a line. Never write a test that reads source or project files and matches a pattern. The smoke test runs
every widget against the mock of the widget API and a minimal DOM; extend it when a widget gains behaviour. No fixed sleeps and no wall-clock
assertions; use fake time or an awaited signal.

## Documentation

Update the documentation a change affects in the same pull request, and describe a user-visible change in
`CHANGELOG.md` under `Unreleased`. Describe the system as it is now, without history. Use no internal hostnames,
private addresses, home paths or credentials, in docs or anywhere else in a diff. Do not commit plans, task lists,
notes or scratch files.

## Pull requests

Open a pull request against `main` when the branch is finished and the commands above pass, and push follow-up
commits rather than force-pushing during review. Leave the Claude Code session link out of pull request descriptions,
comments and reviews, and end a description written by Claude with:

`🤖 Generated with [Claude Code](https://claude.com/claude-code)`
