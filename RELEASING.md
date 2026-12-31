# 发布与自动更新流程

更新源是公开仓库 `herobee919good-lab/qinben-poster`：

- GitHub Releases 保存 APK、独立 HTML 和 `SHA256SUMS.txt`。
- GitHub Pages 保存当前 HTML（`index.html`）、`latest.json` 和 `latest.js`。
- Android 每次启动/回到前台读取 `latest.json`；较高 `versionCode` 会进入不可跳过的强制更新。桌面端只在点击「检查更新」时读取 `latest.js`。

## 首次配置

1. 公开仓库需要启用 GitHub Actions 的 Pages 部署（Source 选择 GitHub Actions），工作流为 [.github/workflows/release.yml](.github/workflows/release.yml)。`github-pages` 环境的部署分支策略需同时允许 `main` 分支和 `v*` 标签（当前仓库已配置）；否则标签触发的发布会在 deploy 阶段被环境保护规则拒绝。
2. 在仓库 Secrets 中设置现有签名材料，名称固定为：
   - `ANDROID_KEYSTORE_BASE64`：现有 `leaf3d-app/keystore/leaf3d-release.jks` 的 Base64；
   - `ANDROID_KEYSTORE_PASSWORD`；
   - `ANDROID_KEY_ALIAS`；
   - `ANDROID_KEY_PASSWORD`。
3. 签名证书必须保持 `c28abf60888854ddfd876ea0908275f262b41d95aaf155e17e2edb4e7a50d8b3`；该公开指纹记录在 [leaf3d-app/update-config.json](leaf3d-app/update-config.json)，工作流构建后会强制校验。丢失或更换密钥会导致旧版无法覆盖安装。
4. `leaf3d-app/update-config.json` 和根 HTML 的 `qinben-update-feed` / `qinben-update-repo` meta 必须分别对应同一个仓库与 Pages 地址。

## 发布新版本

1. 修改根 HTML 的 `qinben-app-version`（如 `0.7.0`）和 `qinben-app-version-code`（必须递增，如 `12`），并更新 [leaf3d-app/build-apk.ps1](leaf3d-app/build-apk.ps1) 默认版本。
2. 在 `release-notes/vX.Y.Z.md` 写入不超过 2000 字的说明；清单、Release 正文与 App 更新弹层都使用这份内容。
3. 提交并推送 `main`，然后创建并推送标签：

```powershell
git tag v0.7.0
git push origin v0.7.0
```

标签触发工作流后依次完成：标签/meta/版本递增/发布说明校验 → 定向测试 → 用 Secrets 中的既有密钥构建签名 APK → 校验证书指纹 → 创建 GitHub Release → 部署 Pages。

## 本地构建

```powershell
cd D:\ai项目 花柱画报
powershell -NoProfile -ExecutionPolicy Bypass -File .\leaf3d-app\build-apk.ps1 -VersionName 0.7.0 -VersionCode 12 -OutputDir draft-apk-v0.7.0-from-root
```

`build-apk.ps1` 必须保持 UTF-8 BOM；默认只写草稿目录，不发布、不覆盖 `dist`。

## 更新器安全边界

- 只信任 HTTPS 的 Pages 清单和该仓库 `github.com/.../releases/download/...` 的 APK 地址。
- 下载后核对文件 SHA-256、大小、包名、versionCode 以及 APK 签名证书与当前应用一致；任何一项失败都删除文件并拒绝安装。
- 更新安装始终经过 Android 系统安装器确认；不卸载应用，不清理 IndexedDB、LOGO 或母本拓印数据。
- 强制状态持久化在应用 SharedPreferences 中。检测到已发布强制新版后，断网或重启旧版不能绕过；用户仍可退出应用，但再次进入会继续强制更新。
- 为保护正在编辑且未导出的画布，回到前台时若检测到未导出内容，强制入口推迟到下一次冷启动；冷启动或无未导出内容时立即强制。
- 只读的 `UpdateFileProvider`（`exported=false`）只把应用专用更新目录中的目标 APK 临时授权给系统安装器。

## 桌面端

桌面「检查更新」只发起一次 HTTPS 脚本请求读取 `latest.js`，校验 `schema/appId/versionCode` 与 Release URL 后展示弹层。下载按钮只跳转 GitHub Release HTML 附件；本地 HTML 不会自动替换，替换前应先导出当前海报。

## 回退

- 已发布的 GitHub Release 与标签不覆盖、不删除；发布错误版本时只能发布更高的修复版本。
- Pages 只指向最新稳定清单。若需停止向桌面用户提示某版本，可回退 Pages 到上一份清单；但已安装 Android 一旦检测到过的强制版本不能靠回退清单放行，必须发布更高版本修复。
- 现有 `leaf3d-app/dist` v0.4.0 保留作为旧发布回退，不参与新流程。
