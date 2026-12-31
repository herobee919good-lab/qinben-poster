# Live 图可行性验证脚本

这些脚本只服务于「安卓 App 生成的文件能否被小红书识别为实况照片」的验证，不属于 App 导出功能。

## 已安装的外部工具

为独立生成和校验素材，验证环境在 `.toolchain/livephoto-node/` 安装了：

- `apple-live-photo-pair-js`（MIT，GitHub `poirot1226/apple-live-photo-pair-js`）：写入 Apple EXIF Tag 17、QuickTime content identifier 和 still-image-time 轨道。
- `live-photo-inspector`（MIT，GitHub `liweitan2046-cyber/live-photo-inspector`）：独立检查 Motion Photo XMP/偏移和 Apple 配对。
- `livephoto-check`：仅用于了解 Apple 配对距离「相机实拍、可做锁屏壁纸」的 Live Photo 还缺什么，不用于判断小红书兼容性。
- `motion-photo`、`@thun888/live-photo`：安装备用的解析库。

这些依赖在 `.toolchain/` 下，被 `.gitignore` 排除；不是 App 或网页的运行时依赖。

## 复现顺序

在 `leaf3d-app` 目录执行：

```powershell
# 1. 从现有 3D 样片生成候选素材
node .\tools\livephoto-spike\build-probes.mjs

# 2. 标准解码器检查
node .\tools\livephoto-spike\validate-probes.mjs

# 3. 独立格式检查器
$ins = '.\.toolchain\livephoto-node\node_modules\live-photo-inspector\bin\live-photo-inspector.js'
node $ins .\test-artifacts\livephoto-verification\probes\candidate-motion-photo.jpg .\test-artifacts\livephoto-verification\probes\candidate-apple-live.livp
```

第 1 步需要 `ffmpeg`、`ffprobe`、`python` 在 PATH 中。生成结果在 `test-artifacts/livephoto-verification/probes/`。

## Android 和小红书检查

- `android-ui.mjs`：通过 ADB 查看 UI 节点、点击、截图；默认连接验证时使用的 Androidbox `emulator-5580`。
- `inspect-xhs-apk.py`：扫描小红书 APK 的 DEX/资源字符串。它只作为旁证，字符串存在不能证明小红书会识别候选文件。
- `fetch-ranged.mjs`、`find-xhs-apk.mjs`：下载和查找安装包时的辅助脚本，不属于验证素材生成流程。
- `extract-embedded.mjs`：按 Motion Photo XMP 的偏移从 JPG 中取出内嵌 MP4，供 `ffprobe`/`ffmpeg` 或遗留的 `tests/inspect-mp4.mjs` 检查。

安装包没有放进交付目录。验证时使用腾讯应用宝页面展示的 `com.xingin.xhs` 9.60.1（开发者：行吟信息科技（上海）有限公司，2026-12-23 更新）安装包，来源和校验信息记录在最终报告里。

## 注意

`candidate-motion-photo.jpg` 是单个 JPG 文件，但它内部含有 3 秒 H.264 数据；`candidate-apple-live.MOV` 也是视频。Live Photo / Motion Photo 不可能完全不含动态视频数据。这里的「不生成 MP4」只表示最终产物不是独立的 `.mp4` 视频，而是以照片形式存在。

用户真机确认该路线后，v0.2.0 已经把这套 Motion Photo 单 JPG 封装用于 App 正式导出；本目录的验证素材和脚本保留用于复现、回归和格式排查。
