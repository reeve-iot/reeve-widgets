# Contributing

## Prerequisites

- Python 3.
- Node.js, the major version in [.nvmrc](.nvmrc).

The tools use only the standard libraries of both. There is nothing to install and no build step.

## Building and testing

```bash
python3 tools/generate.py      # regenerate every widgets/<id>/reeve-widget.json
python3 tools/validate.py      # check manifests, checksums and bundle syntax
node tools/smoke_test.mjs      # run every widget against a mock SDK and DOM
python3 tools/pack.py          # build dist/<id>-<version>.layer.tar
```

CI runs the same four commands and fails when `generate.py` changes or adds a file. After any edit of a
`widget.json` or a `widget.js`, run `python3 tools/generate.py` and commit the regenerated `reeve-widget.json` with
your change.

What each check covers is described in [docs/operations/README.md](docs/operations/README.md#validation).

## Adding or changing a widget

1. Create `widgets/<id>/widget.json` (copy an existing one) and `widgets/<id>/widget.js`. The directory name is the
   widget id. The directory holds only `widget.json`, `reeve-widget.json` and `.js` files.
2. Write the bundle as one IIFE in plain JavaScript that uses only the DOM and `window.ReeveWidgetSDK`. Read bound
   device ids from `config[bindingName]` in `onConfig`, use canonical dotted keys for `subscribe` and `callAction`,
   ignore null updates, and show a configure hint when nothing is bound. The full set of rules is in
   [docs/architecture/README.md](docs/architecture/README.md#rules), and the SDK is documented in
   [Reeve's custom widget reference](https://github.com/reeve-iot/reeve/blob/main/docs/reference/custom-widgets.md).
3. Bump `version` in `widget.json` for any change that should reach users. A version that is already published is
   never published again.
4. Run the four commands above. A new widget with a safety-critical action needs the two-tap confirmation, and the
   smoke test must cover it.
5. Describe the change in `CHANGELOG.md` under a `## [Unreleased]` heading.

## Pull requests

Open a pull request against `main`. Keep it to one change, include the regenerated `reeve-widget.json` files, and
make sure CI is green.

CodeRabbit reviews a pull request once, when it is opened against `main`. Later pushes are not reviewed
automatically: comment `@coderabbitai review` to review the commits since the last review, or
`@coderabbitai full review` to review the whole change again. Renovate's pull requests are skipped. Its settings live
in `.coderabbit.yaml`.

## Releasing

1. Move the `Unreleased` entries in `CHANGELOG.md` under a new heading `## [X.Y.Z] - YYYY-MM-DD`, and add the link
   reference `[X.Y.Z]: https://github.com/reeve-iot/reeve-widgets/releases/tag/vX.Y.Z` with the others at the end of
   the file.
2. Merge to `main`, then push the tag `vX.Y.Z`.

The tag names the release, not a widget version: each widget keeps its own `version`. The release workflow
(`.github/workflows/release.yml`) runs the checks, pushes every widget version that is not yet on `ghcr.io` as
`ghcr.io/reeve-iot/reeve-widgets/<id>:<version>`, and lists each widget's manifest digest in the job summary. A
version already on `ghcr.io` is skipped, so bump the widget's version to publish a change. The workflow then creates
the GitHub Release for the tag, with the matching section of `CHANGELOG.md` as its notes. A tag without a matching
section fails before anything is pushed.

To make a new version available to Reeve hosts, list it in
[reeve-iot/reeve-index](https://github.com/reeve-iot/reeve-index) with the digest from the job summary.

## Reporting a bug

Include the widget id and version, the Reeve version, and what the widget showed. Security issues go through
[SECURITY.md](SECURITY.md), not the public tracker.
