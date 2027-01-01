#!/usr/bin/env python3
from __future__ import annotations

import io
import json
import pathlib
import sys
import tarfile

from generate import ENTRY_MANIFEST, MANIFEST_FILE, ROOT, bundle_source, widget_dirs

DIST_DIR = ROOT / "dist"


def log(msg: str) -> None:
    print(msg, file=sys.stderr)


def member(name: str, data: bytes) -> tuple[tarfile.TarInfo, io.BytesIO]:
    info = tarfile.TarInfo(name)
    info.size = len(data)
    info.mode = 0o644
    info.mtime = 0
    info.uid = info.gid = 0
    info.uname = info.gname = ""
    info.type = tarfile.REGTYPE
    return info, io.BytesIO(data)


def pack_widget(widget_dir: pathlib.Path) -> pathlib.Path:
    entry = json.loads((widget_dir / ENTRY_MANIFEST).read_text("utf-8"))
    names = [MANIFEST_FILE] + list(entry["bundleFiles"])
    out = DIST_DIR / f"{entry['id']}-{entry['version']}.layer.tar"
    with tarfile.open(out, "w", format=tarfile.USTAR_FORMAT) as tar:
        for name in names:
            src = bundle_source(widget_dir, name)
            if not src.is_file():
                raise SystemExit(f"{entry['id']}: '{name}' not found at {src}")
            tar.addfile(*member(name, src.read_bytes()))
    log(f"packed {out.relative_to(ROOT)}  ({', '.join(names)})")
    return out


def main() -> int:
    DIST_DIR.mkdir(exist_ok=True)
    dirs = widget_dirs()
    for widget_dir in dirs:
        pack_widget(widget_dir)
    log(f"packed {len(dirs)} widget layer(s) into {DIST_DIR.relative_to(ROOT)}/")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
