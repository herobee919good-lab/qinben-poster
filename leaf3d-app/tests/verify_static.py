#!/usr/bin/env python3
"""Verify that the Android draft is packaged from the project's root HTML."""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT.parent
SOURCE = PROJECT / "亲本画报.html"
ADAPTER = ROOT / "web" / "android-adapter.js"
HTML = ROOT / "web" / "leaf3d.html"
ASSET = ROOT / "android" / "assets" / "www" / "index.html"
MANIFEST = ROOT / "android" / "AndroidManifest.xml"
RES = ROOT / "android" / "res"
AAPT2 = ROOT / ".toolchain" / "sdk" / "build-tools" / "36.0.0" / "aapt2.exe"
DEFAULT_BUILD_INFO = ROOT / "draft-apk-v0.6.0-from-root" / "build-info.json"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition: bool, message: str) -> None:
    if not condition:
        raise SystemExit("FAIL: " + message)
    print("PASS: " + message)


def build_expected() -> bytes:
    source = SOURCE.read_bytes()
    adapter = ADAPTER.read_text(encoding="utf-8").rstrip()
    require(b"</body>" in source and source.count(b"</body>") == 1, "根目录成品有且仅有一个 </body>")
    require(b"android-host-adapter" not in source, "根目录成品本身不含 Android 适配器注入")
    injection = (
        b'<script id="android-host-adapter">\n'
        + adapter.encode("utf-8")
        + b"\n</script>\n"
    )
    return source.replace(b"</body>", injection + b"</body>", 1)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--build-info", type=Path, default=DEFAULT_BUILD_INFO,
                        help="检查指定 build-info.json（默认检查根目录生成的新草稿）")
    args = parser.parse_args()

    require(SOURCE.is_file(), "根目录成品 亲本画报.html 存在")
    require(ADAPTER.is_file(), "Android 保存适配器存在")
    require(HTML.is_file() and ASSET.is_file(), "Android 打包 HTML 与 WebView 资源存在")

    expected = build_expected()
    require(HTML.read_bytes() == expected, "web/leaf3d.html 等于根目录成品仅注入一次适配器后的结果")
    require(ASSET.read_bytes() == expected, "android/assets/www/index.html 与打包 HTML 字节一致")

    html = expected.decode("utf-8")
    require('<title>植物亲本画报</title>' in html, "页面标题为植物亲本画报")
    tabs = re.findall(r'class="tab[^"]*"[^>]*data-tab="([^"]+)"', html)
    require(tabs == ["material", "text", "bg", "gallery", "imprint"], f"保留根目录五个栏目：{tabs}")
    require('class="console-scroll"' in html, "包含根目录手机端编辑滚动区与贴底导出栏结构")
    require("backdrop-filter" in html, "根目录毛玻璃主题样式保留")
    require(html.count('id="android-host-adapter"') == 1, "Android 适配器只注入一次")
    require('id="tab-photo3d"' not in html and 'class="photo3d-launcher"' not in html,
            "不再包含旧单栏 3D 页面结构")
    require('id="feedbackSponsorBtn"' in html, "保留根目录顶栏反馈赞助按钮")
    require("QinbenHost" in html and "beginImageExport" in html and "appendImageExport" in html
            and "finishImageExport" in html and "abortImageExport" in html,
            "包含根目录宿主钩子与 Android PNG/JPG 通用保存适配器")
    require("QinbenHandleBack" in html, "包含放大预览时优先消费 Android 返回键的页面钩子")
    require('id="checkUpdateBtn"' in html and "qinben-update-feed" in html
            and "QinbenUpdateManifest" in html, "根目录成品包含桌面端更新清单入口与清单读取逻辑")
    adapter = ADAPTER.read_text(encoding="utf-8")
    require("checkForUpdates" not in adapter, "Android 适配器不暴露手动更新检查桥接")
    require("is-android-host" in adapter, "Android 适配器为页面添加宿主标记以隐藏手动检查入口")
    main_activity = (ROOT / "android" / "java" / "com" / "jiawei" / "qinben3d" / "MainActivity.java").read_text(encoding="utf-8")
    hook_index = main_activity.find("QinbenHandleBack")
    guard_index = main_activity.find("QinbenPosterHasContent")
    require(hook_index != -1 and guard_index != -1 and hook_index < guard_index,
            "MainActivity 的返回键处理先调用 QinbenHandleBack，再检查 QinbenPosterHasContent")
    require("LOAD_NO_CACHE" in main_activity and "clearCache(true)" in main_activity
            and "shouldInterceptRequest" in main_activity and "Loaded HTML build=" in main_activity,
            "MainActivity 禁用/清理 WebView 缓存、拦截本地首页并记录实际 HTML 版本")
    require("UpdateManager" in main_activity and "onResume()" in main_activity and "onPause()" in main_activity,
            "MainActivity 在启动/前台/后台生命周期接入强制更新管理器")
    require(not re.search(r'<script[^>]+src=', html, re.I), "页面没有外部脚本")
    require(not re.search(r'<link[^>]+href=["\']https?://', html, re.I), "页面没有外部样式表")

    manifest = MANIFEST.read_text(encoding="utf-8")
    require('package="com.jiawei.qinben3d"' in manifest, "Android 包名为 com.jiawei.qinben3d")
    permissions = re.findall(r'android:name="(android\.permission\.[^"]+)"', manifest)
    require(sorted(permissions) == sorted([
        "android.permission.INTERNET",
        "android.permission.REQUEST_INSTALL_PACKAGES",
    ]), f"清单只声明更新所需的联网和安装权限：{permissions}")
    require("usesCleartextTraffic=\"false\"" in manifest, "清单禁止明文网络流量")
    require('android:name=".UpdateFileProvider"' in manifest
            and 'android:authorities="com.jiawei.qinben3d.updates"' in manifest
            and 'android:exported="false"' in manifest
            and 'android:grantUriPermissions="true"' in manifest,
            "更新 APK 由不导出的受限 FileProvider 临时授权给系统安装器")
    require("DownloadManager" in (ROOT / "android" / "java" / "com" / "jiawei" / "qinben3d" / "UpdateManager.java").read_text(encoding="utf-8"),
            "Android 更新器通过系统 DownloadManager 下载")
    update_manager = (ROOT / "android" / "java" / "com" / "jiawei" / "qinben3d" / "UpdateManager.java").read_text(encoding="utf-8")
    for marker in ("setCancelable(false)", "getPackageArchiveInfo", "getApkContentsSigners",
                   "sha256(file)", "canRequestPackageInstalls", "QinbenPosterHasContent"):
        require(marker in update_manager, f"Android 强制更新器包含关键校验/保护：{marker}")
    update_config = json.loads((ROOT / "update-config.json").read_text(encoding="utf-8-sig"))
    require(update_config.get("appId") == "com.jiawei.qinben3d", "更新配置包名正确")
    require("__QINBEN_OWNER__" not in json.dumps(update_config)
            and "__QINBEN_OWNER__" not in html, "更新配置与根目录成品已写入真实 GitHub 仓库/Pages 地址")
    require(update_config.get("manifestUrl", "").startswith("https://")
            and update_config.get("manifestUrl", "").endswith("/latest.json"),
            "更新清单地址为 HTTPS 的 latest.json")
    require((RES / "drawable-nodpi" / "logo_icon_foreground.png").is_file()
            and (RES / "drawable-nodpi" / "logo_icon_monochrome.png").is_file(),
            "Android 已接入 LOGO 前景与单色图标资源")
    v33_icon = (RES / "mipmap-anydpi-v33" / "ic_launcher.xml").read_text(encoding="utf-8")
    require("@drawable/logo_icon_monochrome" in v33_icon, "Android 13+ 单色主题图标引用 LOGO 单色层")

    build_info_path = args.build_info if args.build_info.is_absolute() else (ROOT / args.build_info)
    require(build_info_path.is_file(), f"构建信息存在：{build_info_path}")
    build_info = json.loads(build_info_path.read_text(encoding="utf-8-sig"))
    apk = build_info_path.parent / build_info["name"]
    require(apk.is_file(), f"APK 存在：{apk.name}")
    require(build_info.get("sourceHtml") == "亲本画报.html", "构建元数据记录唯一网页来源为根目录成品")
    source_path = build_info.get("sourceHtmlPath")
    require(isinstance(source_path, str) and Path(source_path).resolve() == SOURCE.resolve(),
            "构建元数据记录的源路径解析为指定的根目录亲本画报.html")
    require(build_info.get("rootHtmlSha256") == sha256(SOURCE), "构建元数据中的根目录成品哈希与当前文件一致")
    require(build_info.get("adapterSha256") == sha256(ADAPTER), "构建元数据中的 Android 适配器哈希与当前文件一致")
    require(build_info.get("htmlSha256") == sha256(HTML), "构建元数据中的打包 HTML 哈希与当前文件一致")
    require(build_info.get("webAssetSha256") == sha256(ASSET), "构建元数据中的 WebView 资源哈希与当前文件一致")
    require(build_info.get("sha256") == sha256(apk), "构建元数据中的 APK 哈希与当前文件一致")
    require(build_info.get("updateManifestUrl") == update_config.get("manifestUrl"),
            "APK 编译时注入的更新清单地址与 update-config.json 一致")
    require(build_info.get("updateReleaseRepository") == update_config.get("releaseRepository"),
            "APK 编译时注入的 Release 仓库与 update-config.json 一致")
    expected_version_meta = f'<meta name="qinben-app-version" content="{build_info["versionName"]}">'
    expected_code_meta = f'<meta name="qinben-app-version-code" content="{build_info["versionCode"]}">'
    require(expected_version_meta in html and expected_code_meta in html,
            "打包 HTML 的版本 meta 与 build-info 的 versionName/versionCode 一致")

    with zipfile.ZipFile(apk) as archive:
        packed = archive.read("assets/www/index.html")
        require(hashlib.sha256(packed).hexdigest() == sha256(HTML), "APK 内网页与根目录生成的打包 HTML 字节一致")
        require("classes.dex" in archive.namelist(), "APK 包含编译后的 classes.dex")
    require(packed.decode("utf-8").count('id="android-host-adapter"') == 1, "APK 内适配器只出现一次")
    packed_html = packed.decode("utf-8")
    require(expected_version_meta in packed_html and expected_code_meta in packed_html,
            "APK 内 HTML 的版本 meta 与 APK 版本一致")
    for marker in ("imprintBatchDeleteDialog", "is-imprint-picker", "contentKey", "exitImprintSelectionMode",
                   "applyImprintDragRangeSelection", "armImprintClickSuppression", "startImprintDragAutoScroll"):
        require(marker in packed_html, f"APK 内 HTML 包含当前功能标识：{marker}")

    if AAPT2.is_file():
        result = subprocess.run(
            [str(AAPT2), "dump", "badging", str(apk)],
            check=True,
            capture_output=True,
        )
        badging = result.stdout.decode("utf-8", errors="replace")
        require("package: name='com.jiawei.qinben3d'" in badging, "APK 包名正确")
        require(f"versionName='{build_info['versionName']}'" in badging,
                f"APK 版本为 {build_info['versionName']}")
        require(f"versionCode='{build_info['versionCode']}'" in badging,
                f"APK versionCode 为 {build_info['versionCode']}")
        require("targetSdkVersion:'36'" in badging, "APK 目标 Android 16")
        require("android.permission.INTERNET" in badging
                and "android.permission.REQUEST_INSTALL_PACKAGES" in badging,
                "APK badging 包含更新所需的两个权限")
        for forbidden in ("READ_EXTERNAL_STORAGE", "WRITE_EXTERNAL_STORAGE", "READ_MEDIA_IMAGES",
                          "MANAGE_EXTERNAL_STORAGE", "CAMERA", "ACCESS_FINE_LOCATION"):
            require(forbidden not in badging, f"APK 未申请额外权限：{forbidden}")
        require("application-label:'植物亲本画报'" in badging, "APK 应用名称正确")
    else:
        print("SKIP: 未找到 aapt2，跳过 badging 检查")

    dist_info_path = ROOT / "dist" / "build-info.json"
    if dist_info_path.is_file():
        dist_info = json.loads(dist_info_path.read_text(encoding="utf-8-sig"))
        require(dist_info.get("versionName") == "0.4.0"
                and dist_info.get("name", "").endswith("v0.4.0-release.apk"),
                "dist 仍保留 v0.4.0 发布元数据，未被草稿覆盖")

    print("")
    print(f"ROOT  {SOURCE}")
    print(f"ROOT  SHA-256: {sha256(SOURCE)}")
    print(f"HTML  {HTML}")
    print(f"HTML  SHA-256: {sha256(HTML)}")
    print(f"APK   {apk}")
    print(f"APK   SHA-256: {sha256(apk)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
