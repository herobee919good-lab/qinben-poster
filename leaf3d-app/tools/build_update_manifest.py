#!/usr/bin/env python3
"""Generate the GitHub Pages update manifest from a finished release."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote


APP_ID = "com.jiawei.qinben3d"
VERSION_RE = re.compile(r'^\s*<meta name="qinben-app-version" content="(\d+\.\d+\.\d+)">\s*$', re.M)
CODE_RE = re.compile(r'^\s*<meta name="qinben-app-version-code" content="(\d+)">\s*$', re.M)
FEED_RE = re.compile(r'<meta name="qinben-update-feed" content="([^"]+)">')
REPO_RE = re.compile(r'<meta name="qinben-update-repo" content="([^"]+)">')


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_meta(html: str) -> tuple[str, int]:
    version = VERSION_RE.search(html)
    code = CODE_RE.search(html)
    if not version or not code:
        raise ValueError("根 HTML 缺少 qinben-app-version / qinben-app-version-code meta")
    return version.group(1), int(code.group(1))


def release_url(repository: str, tag: str, asset_name: str) -> str:
    return (
        "https://github.com/"
        + repository
        + "/releases/download/"
        + quote(tag, safe="")
        + "/"
        + quote(asset_name, safe="")
    )


def build_manifest(args: argparse.Namespace) -> dict:
    repository = args.repository.strip()
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("repository 必须是 owner/repo 形式")
    tag = args.tag.strip()
    source_html = args.source_html.read_text(encoding="utf-8")
    version_name, version_code = read_meta(source_html)
    if tag != "v" + version_name:
        raise ValueError(f"标签 {tag} 与根 HTML 版本 {version_name} 不一致")
    if not args.apk.is_file():
        raise ValueError(f"APK 不存在：{args.apk}")
    if not args.html.is_file():
        raise ValueError(f"独立 HTML 不存在：{args.html}")
    notes = args.notes_file.read_text(encoding="utf-8").replace("\r\n", "\n").strip()
    if not notes:
        raise ValueError("发布说明不能为空")
    if len(notes) > 2000:
        raise ValueError("发布说明不能超过 2000 字")
    feed = FEED_RE.search(source_html)
    repo_meta = REPO_RE.search(source_html)
    if not feed or not repo_meta or repo_meta.group(1) != repository:
        raise ValueError("根 HTML 的更新仓库 meta 与发布仓库不一致")
    if args.expected_feed_url and feed.group(1) != args.expected_feed_url:
        raise ValueError("根 HTML 的更新清单地址与预期 Pages 地址不一致")

    published_at = args.published_at or datetime.now(timezone.utc).replace(
        microsecond=0
    ).isoformat().replace("+00:00", "Z")
    apk_size = args.apk.stat().st_size
    html_size = args.html.stat().st_size
    if apk_size <= 0 or html_size <= 0:
        raise ValueError("发布附件不能为空文件")
    return {
        "schema": 1,
        "appId": APP_ID,
        "versionName": version_name,
        "versionCode": version_code,
        "publishedAt": published_at,
        "notes": notes,
        "apk": {
            "url": release_url(repository, tag, args.apk.name),
            "sha256": sha256(args.apk),
            "size": apk_size,
        },
        "html": {
            "url": release_url(repository, tag, args.html.name),
            "sha256": sha256(args.html),
            "size": html_size,
        },
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", required=True)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--source-html", type=Path, required=True)
    parser.add_argument("--apk", type=Path, required=True)
    parser.add_argument("--html", type=Path, required=True)
    parser.add_argument("--notes-file", type=Path, required=True)
    parser.add_argument("--site-dir", type=Path, required=True)
    parser.add_argument("--published-at", default="")
    parser.add_argument("--expected-feed-url", default="")
    args = parser.parse_args()
    try:
        manifest = build_manifest(args)
        args.site_dir.mkdir(parents=True, exist_ok=True)
        (args.site_dir / "latest.json").write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        (args.site_dir / "latest.js").write_text(
            "window.QinbenUpdateManifest = "
            + json.dumps(manifest, ensure_ascii=True, separators=(",", ":"))
            + ";\n",
            encoding="utf-8",
        )
        shutil.copyfile(args.source_html, args.site_dir / "index.html")
    except (OSError, ValueError) as error:
        print("FAIL: " + str(error), file=sys.stderr)
        return 1
    print(
        f"OK: v{manifest['versionName']} / code {manifest['versionCode']}; "
        f"APK {manifest['apk']['sha256']}; HTML {manifest['html']['sha256']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
