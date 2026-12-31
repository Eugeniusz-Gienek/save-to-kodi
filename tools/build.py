#!/usr/bin/env python3
# Copyright 2026 Eugeniusz-Gienek
# SPDX-License-Identifier: GPL-3.0-or-later
"""Makes save-to-kodi.xpi (or the file given): src/ and the license, the same bytes for the same sources."""
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "save-to-kodi.xpi"
files = {str(p.relative_to(ROOT / "src")): p for p in sorted((ROOT / "src").rglob("*")) if p.is_file()}
files["LICENSE"] = ROOT / "LICENSE"
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for name in ["manifest.json"] + sorted(set(files) - {"manifest.json"}):
        info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o100644 << 16
        z.writestr(info, files[name].read_bytes())
print("%s: %d files" % (out, len(files)))
