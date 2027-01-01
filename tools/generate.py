#!/usr/bin/env python3
from __future__ import annotations

import hashlib
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WIDGETS_DIR = ROOT / "widgets"
SHARED_DIR = ROOT / "shared"
MANIFEST_FILE = "widget.json"
ENTRY_MANIFEST = "reeve-widget.json"


class WidgetError(Exception):
    pass


def log(msg: str) -> None:
    print(msg, file=sys.stderr)


def shared_files() -> list[str]:
    names = []
    for p in sorted(SHARED_DIR.iterdir()):
        if not p.is_file() or p.is_symlink() or not p.name.endswith(".js"):
            raise WidgetError(f"shared: '{p.name}' is not allowed; shared/ holds only flat .js files")
        names.append(p.name)
    return names


def bundle_source(widget_dir: pathlib.Path, name: str) -> pathlib.Path:
    return (SHARED_DIR if name in shared_files() else widget_dir) / name


def widget_files(widget_dir: pathlib.Path) -> list[str]:
    shared = shared_files()
    names = []
    for p in sorted(widget_dir.iterdir()):
        if p.name in (MANIFEST_FILE, ENTRY_MANIFEST):
            continue
        if not p.is_file() or p.is_symlink():
            raise WidgetError(f"{widget_dir.name}: '{p.name}' is not a regular file; a widget directory holds only flat files")
        if not p.name.endswith(".js"):
            raise WidgetError(
                f"{widget_dir.name}: '{p.name}' is not allowed; a widget directory holds only {MANIFEST_FILE}, "
                f"{ENTRY_MANIFEST} and .js bundle files, because the host runs every bundle file as a script"
            )
        if p.name in shared:
            raise WidgetError(f"{widget_dir.name}: '{p.name}' has the name of a shared file; rename it")
        names.append(p.name)
    return names


def compute_checksum(widget_dir: pathlib.Path, bundle_files: list[str]) -> str:
    h = hashlib.sha256()
    for name in bundle_files:
        h.update(bundle_source(widget_dir, name).read_bytes())
    return "sha256:" + h.hexdigest()


def generate_entry(widget_dir: pathlib.Path) -> dict:
    content = json.loads((widget_dir / MANIFEST_FILE).read_text("utf-8"))
    own_files = widget_files(widget_dir)
    if not own_files:
        raise WidgetError(f"{widget_dir.name}: no .js bundle file found")

    entry_file = content.get("entry")
    if not entry_file:
        raise WidgetError(f"{widget_dir.name}: {MANIFEST_FILE} is missing 'entry'")
    if entry_file not in own_files:
        raise WidgetError(f"{widget_dir.name}: entry '{entry_file}' is not among the widget's files {own_files}")
    bundle_files = shared_files() + own_files

    entry = {
        "id": content["id"],
        "name": content.get("displayName", content["id"]),
        "version": content["version"],
        "manifestFile": MANIFEST_FILE,
        "bundleFiles": bundle_files,
        "checksum": compute_checksum(widget_dir, bundle_files),
    }
    tags = content.get("tags")
    if not tags and content.get("category"):
        tags = [content["category"]]
    if tags:
        entry["tags"] = tags
    if content.get("author"):
        entry["author"] = content["author"]
    if content.get("description"):
        entry["description"] = content["description"]
    return entry


def render_entry(entry: dict) -> str:
    return json.dumps(entry, indent=2, ensure_ascii=False) + "\n"


def widget_dirs() -> list[pathlib.Path]:
    if not WIDGETS_DIR.is_dir():
        raise SystemExit(f"no widgets/ directory at {WIDGETS_DIR}")
    return [d for d in sorted(WIDGETS_DIR.iterdir()) if d.is_dir()]


def main() -> int:
    count = 0
    for widget_dir in widget_dirs():
        if not (widget_dir / MANIFEST_FILE).is_file():
            raise SystemExit(f"{widget_dir.name}: missing {MANIFEST_FILE}")
        try:
            entry = generate_entry(widget_dir)
        except WidgetError as e:
            raise SystemExit(str(e))
        (widget_dir / ENTRY_MANIFEST).write_text(render_entry(entry), "utf-8")
        log(f"wrote {widget_dir.name}/{ENTRY_MANIFEST}  ({entry['checksum'][:23]}…)")
        count += 1
    log(f"generated {count} widget manifest(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
