#!/usr/bin/env python3
"""Tests for the GitHub Pages update manifest generator."""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tools" / "build_update_manifest.py"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class UpdateManifestTests(unittest.TestCase):
    def make_inputs(self, tmp: Path, version: str = "0.6.0", code: int = 11):
        source = tmp / "亲本画报.html"
        source.write_text(
            '<html><head>\n'
            f'  <meta name="qinben-app-version" content="{version}">\n'
            f'  <meta name="qinben-app-version-code" content="{code}">\n'
            '  <meta name="qinben-update-repo" content="example/qinben-poster">\n'
            '  <meta name="qinben-update-feed" content="https://example.github.io/qinben-poster/latest.js">\n'
            '</head><body>植物亲本画报</body></html>\n',
            encoding="utf-8",
        )
        apk = tmp / f"qinben-3d-v{version}-release.apk"
        apk.write_bytes(b"PK\x03\x04android-update-test")
        html = tmp / f"qinben-poster-v{version}.html"
        html.write_bytes(source.read_bytes() + b"<!-- release copy -->\n")
        notes = tmp / "notes.md"
        notes.write_text("- 自动更新\n- 强制更新\n", encoding="utf-8")
        site = tmp / "site"
        return source, apk, html, notes, site

    def run_script(self, *args: str):
        env = os.environ.copy()
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        return subprocess.run(
            [sys.executable, str(SCRIPT), *args],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
        )

    def test_generates_matching_json_and_js(self):
        with tempfile.TemporaryDirectory() as temp:
            tmp = Path(temp)
            source, apk, html, notes, site = self.make_inputs(tmp)
            result = self.run_script(
                "--repository", "example/qinben-poster",
                "--tag", "v0.6.0",
                "--source-html", str(source),
                "--apk", str(apk),
                "--html", str(html),
                "--notes-file", str(notes),
                "--site-dir", str(site),
                "--published-at", "2026-12-31T12:00:00Z",
                "--expected-feed-url", "https://example.github.io/qinben-poster/latest.js",
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            manifest = json.loads((site / "latest.json").read_text(encoding="utf-8"))
            js = (site / "latest.js").read_text(encoding="utf-8")
            prefix = "window.QinbenUpdateManifest = "
            self.assertTrue(js.startswith(prefix))
            self.assertEqual(json.loads(js[len(prefix):].rstrip(";\n")), manifest)
            self.assertEqual(manifest["schema"], 1)
            self.assertEqual(manifest["appId"], "com.jiawei.qinben3d")
            self.assertEqual(manifest["versionName"], "0.6.0")
            self.assertEqual(manifest["versionCode"], 11)
            self.assertEqual(manifest["publishedAt"], "2026-12-31T12:00:00Z")
            self.assertEqual(manifest["notes"], "- 自动更新\n- 强制更新")
            self.assertEqual(
                manifest["apk"]["url"],
                "https://github.com/example/qinben-poster/releases/download/v0.6.0/qinben-3d-v0.6.0-release.apk",
            )
            self.assertEqual(manifest["apk"]["sha256"], sha256(apk))
            self.assertEqual(manifest["apk"]["size"], apk.stat().st_size)
            self.assertEqual(manifest["html"]["sha256"], sha256(html))
            self.assertEqual(manifest["html"]["size"], html.stat().st_size)
            self.assertEqual((site / "index.html").read_bytes(), source.read_bytes())

    def test_rejects_tag_version_mismatch(self):
        with tempfile.TemporaryDirectory() as temp:
            tmp = Path(temp)
            source, apk, html, notes, site = self.make_inputs(tmp)
            result = self.run_script(
                "--repository", "example/qinben-poster",
                "--tag", "v0.6.1",
                "--source-html", str(source), "--apk", str(apk),
                "--html", str(html), "--notes-file", str(notes), "--site-dir", str(site),
            )
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("不一致", result.stderr)
            self.assertFalse((site / "latest.json").exists())

    def test_rejects_wrong_feed_and_long_notes(self):
        with tempfile.TemporaryDirectory() as temp:
            tmp = Path(temp)
            source, apk, html, notes, site = self.make_inputs(tmp)
            common = [
                "--repository", "example/qinben-poster", "--tag", "v0.6.0",
                "--source-html", str(source), "--apk", str(apk),
                "--html", str(html), "--notes-file", str(notes), "--site-dir", str(site),
            ]
            wrong_feed = self.run_script(*common, "--expected-feed-url", "https://other.example/latest.js")
            self.assertNotEqual(wrong_feed.returncode, 0)
            notes.write_text("字" * 2001, encoding="utf-8")
            long_notes = self.run_script(*common)
            self.assertNotEqual(long_notes.returncode, 0)
            self.assertIn("2000", long_notes.stderr)
            self.assertFalse((site / "latest.json").exists())


if __name__ == "__main__":
    unittest.main()
