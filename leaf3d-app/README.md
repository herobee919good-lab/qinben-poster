# 植物亲本画报 · Android（v0.6.0：GitHub Releases + Pages 自动强制更新）

当前 Android APK 直接复用项目根目录的 `亲本画报.html`（五个栏目、毛玻璃主题、双画布 3D/Live、PNG 导出、触摸滑动修复、导入 Worker、拓印单框进度、图库式选择页、批量删除/触摸拖选和主档案去重都在其中），仅在打包时注入保存适配器。下面关于旧「单独亲本画布」派生的记录是历史，已被顶部最新状态覆盖；本地 `leaf3d-app/dist` 仍是旧 v0.4.0，但 v0.6.0 已作为 GitHub Release 发布，根目录安装副本为 `植物亲本画报-v0.6.0.apk`。

**2026-12-31 最新版本（v0.6.0 / versionCode 11）：** 唯一目标为根目录 `D:\ai项目 花柱画报\亲本画报.html`（854,817 字节、16,894 行、SHA-256 `69b032fc91d6d8b895d1cdb902c9fc8546f1988a50113f6fa9c48fc381e68340`）；打包网页 857,746 字节、16,973 行、SHA-256 `248115abcf49d60c1d0bf2c75d7c87b8a0a1b7a991508375f46cacf8c4b525b6`。本轮新增 GitHub Releases + Pages 自动更新：Android 启动/回前台时通过 `UpdateManager` 自动检查 Pages `latest.json`，发现更高 versionCode 即进入不可取消的强制更新界面，无手动检查、无稍后；下载走 `DownloadManager` 到应用专用目录，安装前校验文件大小、SHA-256、包名、versionCode 与签名证书，失败删除并拒绝安装；仅新增 `INTERNET`/`REQUEST_INSTALL_PACKAGES` 权限与不导出的 `UpdateFileProvider`；回前台时若画布有未导出内容则推迟到下次冷启动。桌面端顶栏新增「检查更新」，点击后加载 Pages `latest.js`，新版本时提示并下载独立 HTML；Android 构建隐藏该入口。APK：**485,168 字节、v0.6.0 / versionCode 11、SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`**，根目录安装副本 `植物亲本画报-v0.6.0.apk` 即 GitHub Release 官方附件；本地同源草稿 APK SHA-256 为 `47811969a03d5e6c1142c3e589b04c51d909b43c768b85c4b66df1038fd8bf44`（仅构建时间戳不同）。签名仍为 `c28abf60…8d8b3`。`build-apk.ps1` 默认 v0.6.0/code11/`draft-apk-v0.6.0-from-root`，从 `update-config.json` 注入 Pages 清单地址；`verify_static.py` 默认核对 v0.6.0。测试：清单单测 3/3、桌面更新 13/13、顶栏 17/17、Android 打包 14/14、静态校验通过、预览 46/46、导入 20/20、3D 51/51；P0 仍为 179/187（8 个既有失败）。v0.5.5 及更早版本需手动安装一次 v0.6.0 才能接入更新器；Androidbox 实测记录见根 NOTES。

**v0.2.0 已将原来的循环 MP4 导出替换为 Live 图（JPG）导出；v0.3.0 增加 200% 立体强度、1.5 倍自动轻摆幅度和可调光源效果；v0.4.0 将光源改为可自动左右循环的射灯，新增光源大小与 300% 光影强度，并给转色图补上叶片厚度。**

> **此前状态（已被上段覆盖）：** `dist/` 中已发布 APK 仍是 v0.4.0；本机 `web/leaf3d.html` 与 `android/assets/www/index.html` 已更新为单按钮 3D / 固定参数 / 无灯光页面，并进一步换成「植物亲本画报」标题与项目 LOGO favicon。Android 工程的 `strings.xml`、`MainActivity.java` 可见名称、`android/res` 图标、`build_web.py`、`build-apk.ps1`（v0.5.0 / versionCode 5）和 `tests/verify_static.py` 已按 v0.5.0 品牌草稿更新；2026-12-30 构建过一次本地 release 草稿，但用户要求 **APK 暂缓发布**，草稿 APK/idsig/build-info 已移到 `draft-apk-v0.5.0/`，未交付、未安装、未构建 debug 0.5.0。2026-12-30 按用户确认又同步调整手机导出栏：取消固定，改为位于编辑滚动区内容末尾并贴底，内容超屏时需滚到末尾才看到；新验收草稿在 `draft-apk-v0.5.0-export-bottom/`，同样未发布，`dist/` 仍为 v0.4.0。
> **2026-12-30 最新状态（覆盖下文旧单页说明）：** APK 曾误用旧快照生成旧单栏 3D 页面，该错误草稿已移入 `backups/invalid-draft-v0.5.0-old-3d-ui/`。现在 **`web/build_web.py` 直接读取项目根目录 `亲本画报.html`**，只在 `</body>` 前注入 `web/android-adapter.js`，输出 `web/leaf3d.html` 与 `android/assets/www/index.html`（760,378 字节、SHA-256 `2c909927…`）。新 APK 包含根目录成品的五个栏目、毛玻璃主题、双画布 3D/Live、PNG 与手机导出栏贴底规则；`MainActivity` 增加通用 PNG/Live 分块保存桥接，PNG 进 `Pictures/亲本画报/`，Live 进 `Pictures/亲本画报3D/`。**正确草稿：`draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk`**（452,400 字节、SHA-256 `4bc63c23…`），未发布、未安装；`dist` 仍为 v0.4.0。当前测试为 `run-android-package.mjs` 11/11 与 `verify_static.py` 全部通过。

## 交付物

| 内容 | 文件 |
| --- | --- |
| 独立单文件 HTML | [leaf3d.html](web/leaf3d.html) |
| 独立测试 HTML（单按钮 3D / 无 3D 调节项 / 已移除灯光功能，不打包 APK） | [leaf3d-sway-beam-html-test.html](dist/leaf3d-sway-beam-html-test.html) |
| 独立测试 HTML（v0.4.0） | [leaf3d-v0.4.0-standalone-test.html](dist/leaf3d-v0.4.0-standalone-test.html) |
| 发布 APK（0.4.0） | [qinben-3d-v0.4.0-release.apk](dist/qinben-3d-v0.4.0-release.apk) |
| 调试 APK（0.4.0） | [qinben-3d-v0.4.0-debug.apk](dist/qinben-3d-v0.4.0-debug.apk) |
| 未发布草稿：v0.5.0 更名 + LOGO 图标 release APK（已归档） | [backups/apk-history/draft-apk-v0.5.0/qinben-3d-v0.5.0-release.apk](backups/apk-history/draft-apk-v0.5.0/qinben-3d-v0.5.0-release.apk)（暂缓发布，不交付） |
| **当前未发布验收草稿：v0.5.5，直接由根目录成品生成** | [draft-apk-v0.5.5-from-root/qinben-3d-v0.5.5-release.apk](draft-apk-v0.5.5-from-root/qinben-3d-v0.5.5-release.apk)（仅验收，不发布） |
| 上一版正确 v0.5.0 草稿（已归档） | [backups/apk-history/draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk](backups/apk-history/draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk)（历史，不再交付） |
| 浏览器导出的 Live 图样片 | [photo3d-live-sample.jpg](test-artifacts/photo3d-live-sample.jpg) |
| Android App 内导出的 Live 图样片（v0.2.0） | [photo3d-live-android.jpg](test-artifacts/photo3d-live-android.jpg) |
| App 导出状态截图 | [livephoto-android-export.png](test-artifacts/livephoto-android-export.png) |
| 系统分享面板截图 | [livephoto-android-share.png](test-artifacts/livephoto-android-share.png) |
| Live 图可行性验证报告 | [report.md](test-artifacts/livephoto-verification/report.md) |
| 真机自测步骤 | [self-test.md](test-artifacts/livephoto-verification/self-test.md) |
| 构建元数据 | [build-info.json](dist/build-info.json)、[build-info-debug.json](dist/build-info-debug.json) |

`dist/` 中仍保留 v0.1.0–v0.3.0 的旧 APK 作为历史版本；当前已发布 APK 为 **v0.4.0**。当前未发布验收草稿在 `draft-apk-v0.5.5-from-root/`；v0.5.0–v0.5.4 草稿均已归档到 `backups/apk-history/`，与旧单页草稿一样仅作历史/回退；`dist/build-info.json` 仍为 v0.4.0 元数据。

核心哈希（v0.6.0）：

- 根目录成品（桌面与 Android 唯一 UI/功能来源）：854,817 字节，SHA-256 `69b032fc91d6d8b895d1cdb902c9fc8546f1988a50113f6fa9c48fc381e68340`
- 当前 Android 打包 HTML（根目录成品 + 一次适配器注入）：857,746 字节，SHA-256 `248115abcf49d60c1d0bf2c75d7c87b8a0a1b7a991508375f46cacf8c4b525b6`
- 当前 v0.6.0 APK：485,168 字节，SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`
- 发布 APK v0.4.0：172,932 字节，SHA-256 `033b18e2a34a8770747d2b096da39b353cf98cd23d87cac8fd62a56cf9ab7933`（尚未包含当前 HTML）
- 调试 APK v0.4.0：172,931 字节，SHA-256 `a64e61e38da9c383adea144a993228a0d2498b08731e79ac37dff9eb5392fcf6`（尚未包含当前 HTML）
- 历史草稿 APK v0.5.0（未发布）：436,016 字节，SHA-256 `6cc64ddb9e818aca989ebb5c821b852f0fb61f28d64e85a28b851b66d1b438d7`
- 当前验收草稿/根目录副本 APK v0.5.5（未发布）：468,785 字节，SHA-256 `652ebf69c8c40b0e399ee14574ce13e2889aac44ea63317e1a45fc229c1cedec`（versionCode 10；匹配的 v4 `.idsig` 为 6,656 字节、SHA-256 `b90a2a6d179adaf843ff769aceaf13569e3b3fdb15b6b67cbfc79a1a22a2b7ea`）
- 上一版正确 v0.5.0 草稿（回退用）：456,496 字节，SHA-256 `286448da032e023a337c99e867f3c4779808e502b2671728c5e5605cc53dedc4`

## 它做了什么

- 保留快照中的「亲本画布」：母本、父本、母本转色图、父本转色图四个上传槽；透明边裁切；选中后拖动、缩放、旋转、恢复默认和清空。
- 使用快照中原有的默认背景、品牌字样、日期、LOGO 和母本/父本标注。没有保留文案、背景、多叶画布和母本拓印入口。
- **3D 短片整合进预览图**：页签条隐藏，原 3D 页签和整个 3D 面板（说明文字、状态栏、强度/厚度滑杆、自动轻摆复选框）已删除；预览画布内只有一个「开启 3D / 退出 3D」按钮。
- 按钮开启后固定使用 **立体强度 200%、叶片厚度 70、3 秒经典自动轻摆**，单指或鼠标拖动预览可改变视角；再次点击按钮退出并恢复 2D 编辑。没有任何 3D 调节项。
- 当前 HTML 已**完全移除灯光功能**：没有光源方向、光影强度、光源大小、射灯夹角、循环快慢或自动扫光控件，也没有任何射灯/光源渲染、受光贴图或动态光照代码。叶片顶面直接使用上传的原图像素，只保留厚度的侧壁、投影、分层视差和转色图组投影规则；母本/父本转色图同样显示叶片厚度，预览和导出同步。
- 导出 **单个 Motion Photo JPG（Live 图）**：
  - 静态画面 1080 × 1920；
  - 内含 1080 × 1920、30fps、3 秒、90 帧、无音轨的 H.264 动态视频；
  - JPG 内写入 Motion Photo XMP（`GCamera:MotionPhoto`、`GCamera:MicroVideoOffset`、`Container:Directory`）；
  - App 内保存到系统相册 `Pictures/亲本画报3D/`，桌面浏览器直接下载 `hzhb3d<时间>.jpg`。
- App 内保存后在导出栏显示次要「分享」按钮，系统分享类型为 `image/jpeg`；桌面浏览器隐藏分享按钮。

**产品边界：** 这是普通 Motion Photo JPG，不是小红书专有的 3D 照片格式。Live 图的动态部分本身就是视频，所以「不生成 MP4」指最终产物是单张照片而不是独立 `.mp4` 文件；无法做到完全不产生视频数据。

## 真机与验证状态

- **用户真机确认：** 验证素材 `candidate-motion-photo.jpg` 已在安卓真机上测试成功，用户确认在小红书**发布后显示 LIVE 动态**。用户据此选择用 Live 图导出替换 MP4。
- 用户未提供手机型号、Android 版本、小红书版本、截图或第二账号查看结果；v0.2.0–v0.4.0 实际导出的新文件都还没有再次走真机小红书发布。
- **Android 打包页面与保存桥接测试：** `tests/run-android-package.mjs` 当前 **13/13 通过**。加载当前 `android/assets/www/index.html`，确认来源为根目录五个栏目/毛玻璃成品、手机导出栏仍贴底、适配器与宿主钩子就绪、模拟 Android 原生接口保存 PNG 与 Live JPG（字节签名、1440×2560 PNG、Motion Photo 标识）、保存失败正确中止并恢复、无桥接时不启用宿主、原生返回键内容保护，页面无未预期错误或外部请求。旧单栏页面的 42/42 记录已归档，不再代表当前 APK。
- **Androidbox 模拟器（Android 16，WebView 133）实测：**
  - 调试版 App 内导出 Live 图耗时约 37 秒；
  - 保存为 `Pictures/亲本画报3D/hzhb3d20261230135013.jpg`（2,217,920 字节）；
  - MediaStore 记录为 `image/jpeg`、1080×1920，XMP 列为 BLOB；
  - 独立检查器判定 `motion-photo — healthy`；内嵌视频 H.264、1080×1920、3.000 秒、90 帧，不同时间抽帧哈希不同；
  - 系统分享面板显示「Sharing image」和图片预览；
  - v0.2.0 发布版 APK 覆盖安装后启动成功；v0.3.0 / v0.4.0 APK 已重新构建、签名并通过静态校验，但尚未在模拟器或真机安装验证。
  - **v0.5.5（versionCode 10）** 已在 Androidbox Main（Android 16）实测：在已有 3 张照片的 v0.5.4 上覆盖安装，照片保留；logcat 输出 `Loaded HTML build=0.5.5|10 installed=0.5.5|10`，系统 versionName 0.5.5 / versionCode 10；OCR 确认选择模式内长按拖选 3 张、松手立即点第 3 张变 2 张、普通图库长按不松手直接拖选 3 张、返回键分层正常。验收后模拟器恢复 off。
- **静态校验：** `verify_static.py` 默认核对 `draft-apk-v0.6.0-from-root/build-info.json`，当前全部通过；核对根目录成品 + 一次适配器 = 打包 HTML = APK 内网页、源绝对路径与源哈希、五栏目/反馈按钮/更新入口、Android 宿主标记、强制更新器关键校验、versionName 0.6.0 / versionCode 11、权限仅 `INTERNET` 与 `REQUEST_INSTALL_PACKAGES`、受限 Provider、`dist` 仍为 v0.4.0。

完整证据链和本机未完成项见 [Live 图验证报告](test-artifacts/livephoto-verification/report.md)、[Android 导出独立校验](test-artifacts/android-live-inspector.txt) 和 [Android 导出/分享观察](test-artifacts/livephoto-android-observation.txt)。

## 怎么用

1. 在桌面 Chrome / Edge 打开 [根目录成品](<..\亲本画报.html>)；如需 Android，请从 [v0.6.0 GitHub Release](https://github.com/herobee919good-lab/qinben-poster/releases/tag/v0.6.0) 或项目根目录的 [植物亲本画报-v0.6.0.apk](<..\植物亲本画报-v0.6.0.apk>) 安装；本地 `dist` 的 v0.4.0 仅为历史发布包。已装 v0.5.5 时需手动安装一次 v0.6.0，随后由应用强制自动更新。
2. 在「亲本画布」上传透明底 PNG / WebP 叶片。不透明 JPG 只能按有厚度的相纸处理，界面会提示；没有自动抠图。
3. 在预览图右下角点击「开启 3D」。预览会按固定参数自动播放经典轻摆；拖动画面可改变视角，点「退出 3D」返回 2D 编辑。没有 3D 强度、厚度或自动轻摆调节项。
4. 3D 开启后，导出栏出现在编辑内容最末尾；手机上可向下滚动到头，导出栏会贴在滚动区底边。点「导出 Live 图（JPG）」。App 内保存到系统相册 `Pictures/亲本画报3D/`；桌面浏览器下载 JPG。
5. 在小红书发布页从**系统相册**选择这张 Live 图。是否必须走相册、直接从系统分享面板分享到小红书是否保留实况，尚未在真机区分验证。
6. App 内保存后可在导出栏点「分享」调起系统分享面板。

## Android App 说明

- 包名 `com.jiawei.qinben3d`，应用名「亲本画报 3D」，最低 Android 10（API 29），目标 Android 16（API 36）。
- 编辑器仍为离线 WebView，但自动更新需要网络：清单**只申请 `INTERNET` 和 `REQUEST_INSTALL_PACKAGES`**，不申请存储/相册权限。页面只加载 APK 内本地文件，外部导航仍会被拦截；断网不影响编辑与导出。
- 宿主能力：系统选图（延迟 320ms 回传）、安全区/输入法 padding、返回键退出确认、WebView 渲染进程重建。
- Live 图通过分块 Base64 桥传给原生层：`beginLivePhotoExport`、`appendLivePhotoExport`、`finishLivePhotoExport`、`abortLivePhotoExport`。JS 使用 H.264 生成内嵌视频并封装 Motion Photo JPG；原生层只负责缓存、MediaStore 图片保存和分享。
- 保存写入 `Pictures/亲本画报3D/`（MediaStore.Images，MIME `image/jpeg`），不需要存储权限；分享内容 URI 带临时读取授权。
- 发布版关闭 WebView 远程调试，调试版开启；两者网页资源、Java 逻辑和签名证书相同，仅 debuggable 标志不同。
- 签名材料在 [keystore/](keystore/)（已忽略，不提交），后续升级必须保留同一把密钥；证书 SHA-256 `c28abf60888854ddfd876ea0908275f262b41d95aaf155e17e2edb4e7a50d8b3`。

## 立体方式与内容边界

- 母本照片与其转色图共用一个深度组，父本照片与其转色图共用另一个深度组；背景和文字固定，不跟着变形。
- 深度由透明轮廓、缩放后的原始图像、厚度侧壁和投影组成。它是分层 2.5D 立体，不是建模或真正可绕到侧面的 3D 模型。
- 当前 HTML 不再包含任何灯光或受光处理：叶面直接输出未受光处理的原图，不叠加浮雕明暗、高光或动态光斑；仅保留 3 秒无缝循环的经典轻摆，振幅为原版 1.5 倍。
- 母本/父本转色图与亲本照片共用深度组，现有父本照片存在时由父本绘制整组投影，转色图补自己的叶片厚度且不重复叠加投影。
- 文案、背景、日期、LOGO、母本/父本名称固定；没有「文案」「背景」「多叶画布」「母本拓印」入口。
- 没有草稿、撤销/重做、云端或账号。
- 快照中保留了隐藏旧代码以满足亲本画布的共享依赖；旧模块不可从界面进入，当前页面只显示亲本画布编辑区和预览图内的 3D 开关。
- 没有自动抠图，复杂背景照片需要先在别的工具里做透明底叶片。
- Live 图规格固定：1080×1920、30fps、3 秒、无音轨；不能改时长或音频。
- 输出是一个单 JPG，内部包含动态视频，所以单个文件会达到数 MB；这属于 Motion Photo 的正常结构。

## 构建

本机工具链位于 `.toolchain/`（供继续开发使用，不随 APK 分发）：

- Microsoft Build of OpenJDK 17.0.21.1
- Android SDK Platform 36 的 `android.jar`
- Android Build-Tools 36.0.0
- Python 3.13.17、Node.js 26.13.1 使用系统已安装版本

不需要 Android Studio、Gradle、NDK 或 Capacitor。

```powershell
cd D:\ai项目 花柱画报\leaf3d-app

# 重新生成网页并构建当前版本 APK（默认 v0.6.0 / versionCode 11 / draft-apk-v0.6.0-from-root；正式发布用 GitHub 标签）
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1

# 调试 APK（WebView 远程调试开启）
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1 -DebugBuild
```

[build-apk.ps1](build-apk.ps1) 会自动调用 [web/build_web.py](web/build_web.py)，从项目根目录 `亲本画报.html` 生成 [leaf3d.html](web/leaf3d.html) 并同步到 APK 资源。可用 `-VersionName`、`-VersionCode`、`-OutputDir` 调整版本身份和输出目录；脚本会打印并校验根成品绝对路径及构建前后哈希，默认不会写入 `dist`。

## 测试

```powershell
node .\tests\run-android-package.mjs
python .\tests\verify_static.py
```

当前结果：

- Android 打包页面、保存桥接与隐藏手动更新入口为 **14/14 通过**；`python .\tests\verify_static.py --build-info draft-apk-v0.6.0-from-root/build-info.json` 对 v0.6.0 草稿全部通过。
- 更新清单 `python .\tests\test_update_manifest.py` 为 **3/3**；桌面检查更新 `node .\tests\run-update-check.mjs` 为 **13/13**。
- v0.6.0 的 v3 签名校验通过，证书与 v0.5.5 一致；本地 `dist` 的 v0.4.0 文件仍保持原样。
- 独立校验浏览器的 Live 图样片：

```powershell
$inspector = '.\.toolchain\livephoto-node\node_modules\live-photo-inspector\bin\live-photo-inspector.js'
node $inspector .\test-artifacts\photo3d-live-sample.jpg
node $inspector .\test-artifacts\photo3d-live-android.jpg
```

`tests/inspect-mp4.mjs` 是 v0.1.0 遗留的独立 MP4 解码脚本，仍可用于检查内嵌视频；当前 App 的正式导出已经不是 MP4。

## 尚未验证 / 已知限制

- v0.2.0–v0.4.0 新导出的 JPG 尚未在真机小红书上发布确认；用户真机确认的是验证素材 `candidate-motion-photo.jpg`，不是这些版本导出的文件。v0.5.5 草稿已在 Androidbox 模拟器完成覆盖安装、3 张照片保留、选择模式/普通图库长按拖选、拖后立即点击与返回键验证；长列表滚动保持和边缘自动滚动由桌面 Chrome 触摸套件验证，尚未在真实手机完成长按拖选手感、真实照片导入耗时/内存、导出、保存、分享/返回键和完整发布链路验证。
- v0.6.0 已通过 GitHub Actions 发布并在 Androidbox Main（Android 16）用正式 Pages 清单与本地 versionCode 10 调试测试包完成实测：强制界面、返回键不可关闭、DownloadManager 下载正式 APK、哈希/版本/签名校验、系统安装器覆盖安装，以及更新前预置的 2 条母本拓印记录保留；官方 v0.6.0 覆盖 v0.5.5 启动日志为 `Loaded HTML build=0.6.0|11 installed=0.6.0|11`。真机自动更新、真实「安装未知应用」设置页面和厂商 ROM 表现尚未验收。
- Live 图固定 3 秒；当前 HTML 的自动轻摆固定为经典轨迹。
- 「从相册选图发布」与「从系统分享面板直接发给小红书」是否等价未在真机验证；相册路径是目前推荐的流程。
- 没有第二账号查看证据，也没有记录用户真机的型号、Android/小红书版本和截图。
- 完整流程只在 Androidbox 的 Android 16 模拟器上验证，未覆盖 Android 10–15、厂商 ROM、低端机、真实手机硬件编码器和旧版 System WebView。
- 除 Android 10+ 外，设备需要较新的 Android System WebView（本次为 Chromium 133）才具备 WebCodecs/Canvas 能力；MediaRecorder 回退分支尚未在真机走通。
- 模拟器导出约 37 秒，没有取消按钮；低端设备可能更慢。
- 真实相机照片、复杂叶片重叠和大量图片压力测试没有覆盖。
- 200% 立体强度叠加 1.5 倍轻摆时位移较大，贴近海报边缘的叶片可能被画布裁切；当前 HTML 已移除全部灯光功能，因此没有射灯、光束、浮雕高光或可调光源效果。
- 不内置小红书 SDK，也没有直接发布到小红书的接口。
- 没有自动抠图；固定默认文案/背景/LOGO；不支持草稿、撤销/重做和设置持久化。

## 源码结构

```text
../亲本画报.html              唯一 UI/功能来源（桌面成品直接复用）
web/android-adapter.js        Android 保存适配器：分块保存、失败中止、QinbenHost、返回键内容保护
web/build_web.py              读取根目录成品，仅注入一次适配器，输出打包 HTML 与 WebView 资源
web/leaf3d.html               当前 Android 打包 HTML（根目录成品 + 适配器）
android/java/.../MainActivity.java  WebView 宿主、选图、通用 PNG/JPG 分块保存桥接、更新生命周期接入
android/java/.../UpdateManager.java  Pages 清单检查、DownloadManager 下载、哈希/版本/签名校验与强制更新界面
android/java/.../UpdateFileProvider.java 不导出的只读 APK Provider（临时 URI 授权）
android/assets/www/index.html 与 web/leaf3d.html 字节一致
build-apk.ps1                aapt2 + javac + d8 + zipalign + apksigner
tests/run-android-package.mjs 当前打包页面与保存桥接测试
tests/verify_static.py        来源/打包/APK/签名/更新器/权限/dist 未被覆盖校验
tools/build_update_manifest.py 生成 Pages latest.json/latest.js
tests/test_update_manifest.py 清单生成单元测试
web/source/original.html     历史快照，不再参与 APK 构建
web/photo3d.js、photo3d.css  旧单栏页面历史文件，不再参与 APK 构建
backups/                     改动前备份、旧测试与无效草稿归档
```

当前根目录成品的 SHA-256 为 `69b032fc91d6d8b895d1cdb902c9fc8546f1988a50113f6fa9c48fc381e68340`（16,894 行、854,817 字节）。后续根目录《亲本画报》继续改动时，重新运行 `web/build_web.py` 即可把最新内容带入 Android 打包页面；不要恢复从旧快照生成 APK。自动更新的发布与回退规则见 [RELEASING.md](../RELEASING.md)。
