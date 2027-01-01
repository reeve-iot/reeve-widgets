#!/usr/bin/env python3
from __future__ import annotations

import json
import pathlib
import re
import shutil
import subprocess
import sys

from generate import (
    ENTRY_MANIFEST,
    MANIFEST_FILE,
    WidgetError,
    bundle_source,
    generate_entry,
    render_entry,
    widget_dirs,
)

MAX_FILE_BYTES = 1024 * 1024

CATEGORIES = {"charts", "device-controls", "energy", "presence", "status", "other"}
CAPABILITIES = {"realtime", "history-query", "action-execute"}
BINDING_TYPES = {"Device", "DeviceList", "Room", "UtilityMeter", "Scene", "Number", "String"}
SEMVER = re.compile(
    r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)"
    r"(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?$"
)

errors: list[str] = []


def err(widget: str, msg: str) -> None:
    errors.append(f"[{widget}] {msg}")


def safe_name(name: str) -> bool:
    return bool(name) and "/" not in name and "\\" not in name and name not in (".", "..")


def validate_content_manifest(widget: str, content: dict, bundle_files: list[str]) -> None:
    floor = content.get("minSdkVersion")
    if not (isinstance(floor, str) and SEMVER.match(floor)):
        err(widget, f"{MANIFEST_FILE} 'minSdkVersion' must be a SemVer 2.0.0 version")
    if "minBackendVersion" in content:
        err(widget, f"{MANIFEST_FILE} 'minBackendVersion' may not stand beside 'minSdkVersion', remove it")
    for field in ("id", "version", "displayName", "entry"):
        if not content.get(field):
            err(widget, f"{MANIFEST_FILE} missing required '{field}'")
    if content.get("id") and content["id"] != widget:
        err(widget, f"{MANIFEST_FILE} id '{content['id']}' does not match the directory name")
    version = content.get("version")
    if version and not (isinstance(version, str) and SEMVER.match(version)):
        err(widget, f"{MANIFEST_FILE} version '{version}' is not a SemVer 2.0.0 version without build metadata")
    if "category" in content and content["category"] not in CATEGORIES:
        err(widget, f"{MANIFEST_FILE} category '{content['category']}' not in {sorted(CATEGORIES)}")
    caps = content.get("capabilities")
    if not isinstance(caps, list) or not caps:
        err(widget, f"{MANIFEST_FILE} 'capabilities' must be a non-empty array")
    else:
        bad = [c for c in caps if c not in CAPABILITIES]
        if bad:
            err(widget, f"{MANIFEST_FILE} unknown capabilities {bad}")
    bindings = content.get("dataBindings")
    if not isinstance(bindings, list):
        err(widget, f"{MANIFEST_FILE} 'dataBindings' must be an array")
    else:
        for b in bindings:
            if not isinstance(b, dict) or not b.get("name") or "required" not in b:
                err(widget, f"{MANIFEST_FILE} dataBinding malformed: {b}")
            elif b.get("type") not in BINDING_TYPES:
                err(widget, f"{MANIFEST_FILE} dataBinding type '{b.get('type')}' not in {sorted(BINDING_TYPES)}")
    schema = content.get("configSchema")
    if schema is not None and (not isinstance(schema, dict) or schema.get("type") != "object"):
        err(widget, f"{MANIFEST_FILE} 'configSchema' must have root type \"object\"")
    entry = content.get("entry")
    if entry and entry not in bundle_files:
        err(widget, f"{MANIFEST_FILE} entry '{entry}' not among bundle files {bundle_files}")


def validate_entry_manifest(widget: str, entry: dict, content: dict, widget_dir: pathlib.Path) -> None:
    for field in ("id", "name", "version", "manifestFile", "checksum"):
        if not entry.get(field):
            err(widget, f"{ENTRY_MANIFEST} missing required '{field}'")
    bundle = entry.get("bundleFiles")
    if not isinstance(bundle, list) or not bundle:
        err(widget, f"{ENTRY_MANIFEST} 'bundleFiles' must be a non-empty array")
        bundle = []
    if entry.get("id") != content.get("id"):
        err(widget, f"id mismatch: {ENTRY_MANIFEST} '{entry.get('id')}' vs {MANIFEST_FILE} '{content.get('id')}'")
    if entry.get("version") != content.get("version"):
        err(widget, f"version mismatch: {ENTRY_MANIFEST} '{entry.get('version')}' vs {MANIFEST_FILE} '{content.get('version')}'")
    mf = entry.get("manifestFile")
    if mf and mf != MANIFEST_FILE:
        err(widget, f"manifestFile should be '{MANIFEST_FILE}', got '{mf}'")
    for name in bundle:
        if not isinstance(name, str) or not name.endswith(".js"):
            err(widget, f"bundle file '{name}' is not a .js file; the host runs every bundle file as a script")
    for name in ([mf] if mf else []) + list(bundle):
        if not isinstance(name, str) or not safe_name(name):
            err(widget, f"unsafe or non-flat file name '{name}'")
            continue
        f = bundle_source(widget_dir, name)
        if not f.is_file():
            err(widget, f"referenced file '{name}' does not exist")
        elif f.stat().st_size > MAX_FILE_BYTES:
            err(widget, f"file '{name}' is {f.stat().st_size} bytes, over the 1 MiB limit")


def validate_drift(widget: str, widget_dir: pathlib.Path, current: str) -> None:
    try:
        expected = render_entry(generate_entry(widget_dir))
    except WidgetError as e:
        err(widget, str(e))
        return
    if current != expected:
        err(widget, f"{ENTRY_MANIFEST} is out of date, run python3 tools/generate.py")


def node_check(widget: str, widget_dir: pathlib.Path, bundle: list[str], node: str) -> None:
    for name in bundle:
        if not isinstance(name, str) or not name.endswith(".js") or not bundle_source(widget_dir, name).is_file():
            continue
        res = subprocess.run([node, "--check", str(bundle_source(widget_dir, name))], capture_output=True, text=True)
        if res.returncode != 0:
            err(widget, f"node --check failed on '{name}': {res.stderr.strip()}")


def main() -> int:
    node = shutil.which("node")
    if not node:
        print("node not found on PATH; validate.py needs Node.js to syntax-check the bundles", file=sys.stderr)
        return 1

    seen_ids: dict[str, str] = {}
    widget_count = 0

    for widget_dir in widget_dirs():
        widget = widget_dir.name
        cpath = widget_dir / MANIFEST_FILE
        epath = widget_dir / ENTRY_MANIFEST
        if not cpath.is_file():
            err(widget, f"missing {MANIFEST_FILE}")
            continue
        if not epath.is_file():
            err(widget, f"missing {ENTRY_MANIFEST}, run python3 tools/generate.py")
            continue
        try:
            content = json.loads(cpath.read_text("utf-8"))
        except json.JSONDecodeError as e:
            err(widget, f"{MANIFEST_FILE} invalid JSON: {e}")
            continue
        entry_text = epath.read_text("utf-8")
        try:
            entry = json.loads(entry_text)
        except json.JSONDecodeError as e:
            err(widget, f"{ENTRY_MANIFEST} invalid JSON: {e}")
            continue

        wid = content.get("id")
        if wid in seen_ids:
            err(widget, f"duplicate widget id '{wid}' (also in {seen_ids[wid]})")
        elif wid:
            seen_ids[wid] = widget

        bundle = entry.get("bundleFiles") or []
        validate_content_manifest(widget, content, bundle)
        validate_entry_manifest(widget, entry, content, widget_dir)
        validate_drift(widget, widget_dir, entry_text)
        node_check(widget, widget_dir, bundle, node)
        widget_count += 1

    if errors:
        print(f"VALIDATION FAILED: {len(errors)} problem(s)", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1
    print(f"OK: {widget_count} widget(s) valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
