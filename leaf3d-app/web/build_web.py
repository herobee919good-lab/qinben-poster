#!/usr/bin/env python3
"""Package the project's root 亲本画报.html for the Android WebView.

The root HTML is the single source of truth for the desktop and Android UI.
This build step only appends the small Android file-save adapter before
</body>; it does not read the legacy leaf3d-app snapshot or inject the old
single-page 3D styles/scripts.
"""

from __future__ import annotations

import hashlib
import sys
from pathlib import Path


APP_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = APP_ROOT.parent
SOURCE = PROJECT_ROOT / "亲本画报.html"
ADAPTER = APP_ROOT / "web" / "android-adapter.js"
OUTPUT = APP_ROOT / "web" / "leaf3d.html"
ANDROID_OUTPUT = APP_ROOT / "android" / "assets" / "www" / "index.html"
ADAPTER_ID = b'android-host-adapter'


def require(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit("BUILD FAILED: " + message)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    require(SOURCE.is_file(), f"root HTML not found: {SOURCE}")
    require(ADAPTER.is_file(), f"Android adapter not found: {ADAPTER}")

    source = SOURCE.read_bytes()
    adapter = ADAPTER.read_text(encoding="utf-8").rstrip()

    require(b"</body>" in source, "root HTML has no closing body tag")
    require(source.count(b"</body>") == 1, "root HTML must contain exactly one closing body tag")
    require(ADAPTER_ID not in source, "root HTML already contains an Android adapter marker")
    require("</script" not in adapter.lower(), "Android adapter must not contain a closing script tag")

    text = source.decode("utf-8")
    require('<title>植物亲本画报</title>' in text, "root HTML title is not 植物亲本画报")
    for tab in ("material", "text", "bg", "gallery", "imprint"):
        require(f'data-tab="{tab}"' in text, f"root HTML is missing the {tab} tab")
    require('class="console-scroll"' in text, "root HTML is missing the mobile console scroll wrapper")
    require("QinbenHost" in text, "root HTML is missing the optional host save hook")
    require("backdrop-filter" in text, "root HTML is missing the glass theme styles")
    require('id="tab-photo3d"' not in text, "root HTML still looks like the legacy single-page editor")

    injection = (
        b'<script id="android-host-adapter">\n'
        + adapter.encode("utf-8")
        + b"\n</script>\n"
    )
    packaged = source.replace(b"</body>", injection + b"</body>", 1)
    require(packaged.count(ADAPTER_ID) == 1, "Android adapter marker must occur once")

    OUTPUT.write_bytes(packaged)
    ANDROID_OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    ANDROID_OUTPUT.write_bytes(packaged)

    root_digest = hashlib.sha256(source).hexdigest()
    output_digest = hashlib.sha256(packaged).hexdigest()
    print(f"ROOT: {SOURCE}")
    print(f"root bytes: {len(source)}")
    print(f"root sha256: {root_digest}")
    print(f"HTML: {OUTPUT}")
    print(f"bytes: {OUTPUT.stat().st_size}")
    print(f"sha256: {output_digest}")
    print(f"Android asset: {ANDROID_OUTPUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
