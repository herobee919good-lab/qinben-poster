# LOGO App 图标套件

由桌面原图 `LOGO.png` 生成。图案只做了透明边界紧裁、等比例缩小与居中排版；没有拉伸、反色或重绘，原有深墨色、棕绿色和纹理均保留。统一使用浅鼠尾草绿底色 `#E9EFE3`，与现有 App 的启动图标背景色一致。

## 先用哪个

| 使用场景 | 文件 | 说明 |
| --- | --- | --- |
| 通用 / 应用商店 / 设计软件 | `LOGO-1024.png` | 1024 × 1024，不透明、直角满铺；通用母版 |
| 通用中等尺寸 | `LOGO-512.png`、`LOGO-256.png` | 不透明、直角满铺 |
| 常用小尺寸 | `LOGO-180.png`、`LOGO-120.png` | 不透明、直角满铺 |
| Windows 软件、快捷方式 | `LOGO.ico` | 圆角透明外沿，9 个尺寸：16 / 20 / 24 / 32 / 40 / 48 / 64 / 128 / 256 |
| macOS 应用 | `LOGO.icns` | 圆角透明外沿，含 32 / 64 / 128 / 256 / 512 / 1024 |
| iPhone / iPad / Xcode | `ios/AppIcon.appiconset/` | 18 个槽位、18 个独立 PNG，全部不透明，无预裁圆角 |
| Android（现代自适应 + 旧版） | `android/res/` | 前景、背景、单色主题图标、圆形与传统密度图标齐全 |
| 网站 / PWA | `web/` | favicon、Apple Touch Icon、192 / 512 普通版与 maskable 版 |
| 快速看效果 | `preview.png` | 大图和小尺寸预览 |

## iOS

把整个 `ios/AppIcon.appiconset` 文件夹拖入 Xcode 的 AppIcon 资源槽即可。`Contents.json` 已写好，覆盖 iPhone、iPad 和 App Store 1024 px 槽位。所有文件均为 RGB PNG、无 Alpha 通道、未预先圆角，由系统统一裁切圆角。

## Android

1. 先备份原工程的 `res` 目录。
2. 把本套件 `android/res` 内的文件夹内容合并到 App 的 `res` 目录；遇到同名 `ic_launcher*.xml` 时替换。
3. 前景、背景和单色层使用新的 `logo_icon_*` 名称，不会与旧资源重名；`ic_launcher*.xml` 与旧版 `mipmap-*/ic_launcher*.png` 使用标准名称，已有同名文件时请覆盖。原先的 `drawable/ic_launcher_foreground.xml` 如不再使用可删除。
4. 重新构建并安装 APK。

- **自适应图标**：`mipmap-anydpi-v26` 为前景 + 纯色背景；`mipmap-anydpi-v33` 另含 `<monochrome>` 单色主题图标。
- **安全区**：432 px 前景图层对应 108 dp，LOGO 位于中央安全区；系统裁成圆形、方形或圆角方形后，图案高度约占可见区域的 70%。
- **旧版图标**：`mdpi` 48、`hdpi` 72、`xhdpi` 96、`xxhdpi` 144、`xxxhdpi` 192 px，同时提供圆角方形 `ic_launcher.png` 与圆形 `ic_launcher_round.png`。
- **颜色资源**：`values/logo_icon_colors.xml` 中的 `logo_icon_background` = `#E9EFE3`。

## Web / PWA

- `favicon.ico`：16 / 32 / 48 px。
- `apple-touch-icon.png`：180 px，不透明。
- `icon-192.png`、`icon-512.png`：普通用途，满铺不透明。
- `icon-maskable-192.png`、`icon-maskable-512.png`：maskable 专用，缩小图案并保留更大安全边距。
- `site.webmanifest`：已关联以上图标；上线前请把其中的 `name`、`short_name`、`start_url` 改为正式信息。

## 尺寸与格式

| 套件 | 尺寸 |
| --- | --- |
| 通用 PNG | 1024 / 512 / 256 / 180 / 120 |
| iOS | iPhone：40 / 60 / 58 / 87 / 80 / 120 / 180；iPad：20 / 40 / 29 / 58 / 76 / 152 / 167；App Store：1024 |
| Android 前景图层 | 432 px RGBA，透明背景 |
| Android 旧版图标 | 48 / 72 / 96 / 144 / 192 |
| Windows ICO | 16 / 20 / 24 / 32 / 40 / 48 / 64 / 128 / 256 |
| macOS ICNS | 32 / 64 / 128 / 256 / 512 / 1024 |
| Web | favicon 16 / 32 / 48；Touch 180；PWA 192 / 512；maskable 192 / 512 |

## 来源

- 原图：`C:\Users\58344\Desktop\LOGO.png`（2480 × 3508，RGBA 透明底，300 dpi）。
- 可见图案边界：`(505, 942)` 至 `(1915, 2450)`，净尺寸 1410 × 1508。
- 背景色：`#E9EFE3`（RGB 233, 239, 227）。
- 成品外沿圆角比例：22.5%（仅用于 ICO、ICNS 和旧版 Android）；iOS 母版保持直角满铺。
