#!/usr/bin/env python3
"""Pack an Apple-style JPEG + MOV pair into a LIVP (ZIP) reference package."""

import sys
import zipfile
from pathlib import Path


def main() -> int:
    output = Path(sys.argv[1])
    sources = [Path(item) for item in sys.argv[2:]]
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for source in sources:
            archive.write(source, arcname=source.name)
    print(output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
