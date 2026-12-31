#!/usr/bin/env python3
"""Static marker scan of the Xiaohongshu Android APK.

This is supporting evidence only. A string in the APK does not prove that the
client recognizes a generated file when it is selected for a post.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path


MARKERS = [
    "GCamera",
    "MotionPhoto",
    "MicroVideoOffset",
    "MicroVideo",
    "Container:Directory",
    "still-image-time",
    "com.apple.quicktime.content.identifier",
    "com.apple.quicktime.still-image-time",
    "com.apple.quicktime.live-photo-info",
    "live_photo",
    "livePhoto",
    "LivePhoto",
    "motion_photo",
    "motionPhoto",
    "MotionPhotoParser",
    "OLIVE",
    "OLiveDecodeImpl",
    "JpegOLiveWriter",
    "OLiveCreator",
    "motionPhotoVideoStart",
    "motionPhotoEditorFlag",
    "xmp containerItems is null or empty",
    "实况照片",
    "实况图",
    "动态照片",
]


def snippet(data: bytes, position: int, length: int = 170) -> str:
    start = max(0, position - length)
    end = min(len(data), position + length)
    raw = data[start:end]
    text = raw.decode("utf-8", "replace")
    text = re.sub(r"[\x00-\x08\x0b-\x1f\x7f]+", " ", text)
    return text.replace("\ufffd", "?")


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: inspect-xhs-apk.py <apk> <output-json>", file=sys.stderr)
        return 2
    apk = Path(sys.argv[1])
    output = Path(sys.argv[2])
    data = apk.read_bytes()
    report = {
        "inspectedAt": datetime.now(timezone.utc).isoformat(),
        "apk": str(apk),
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "method": "Raw byte marker scan of DEX and resources. Presence is not proof of behavior.",
        "entries": {},
        "markers": {},
    }
    with zipfile.ZipFile(apk) as archive:
        names = archive.namelist()
        dex_names = sorted(name for name in names if re.fullmatch(r"classes\d*\.dex", name))
        scan_names = dex_names + ["resources.arsc"]
        report["entries"] = {
            "total": len(names),
            "dex": dex_names,
            "nativeLibraries": sorted(name for name in names if name.startswith("lib/") and name.endswith(".so"))[:40],
            "scanned": scan_names,
        }
        for name in scan_names:
            try:
                body = archive.read(name)
            except KeyError:
                continue
            for marker in MARKERS:
                encoded = marker.encode("utf-8")
                positions = []
                start = 0
                while len(positions) < 6:
                    index = body.find(encoded, start)
                    if index < 0:
                        break
                    positions.append(index)
                    start = index + len(encoded)
                if not positions:
                    continue
                entry = report["markers"].setdefault(marker, {"total": 0, "byEntry": {}})
                entry["total"] += body.count(encoded)
                entry["byEntry"][name] = {
                    "count": body.count(encoded),
                    "snippets": [snippet(body, position) for position in positions[:2]],
                }
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "apkBytes": report["bytes"],
        "apkSha256": report["sha256"],
        "dexCount": len(dex_names),
        "markers": {key: value["total"] for key, value in sorted(report["markers"].items())},
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
