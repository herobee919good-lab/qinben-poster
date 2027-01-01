# 《植物亲本画报》项目进度 NOTES

> 更新日期：2027-01-02（补充“安装后系统仍显示 0.5.5”的反馈与解决确认；v0.6.0 产物与发布流程未改）  
> 项目目录：`D:\ai项目 花柱画报`（DSH 工作区标题「ai项目 花烛画报」与磁盘目录名不同，目录名不要擅自修改）  
> 当前网页成品：[亲本画报.html](亲本画报.html)，**854,817 字节、16,894 行**  
> 网页成品 SHA-256：`69b032fc91d6d8b895d1cdb902c9fc8546f1988a50113f6fa9c48fc381e68340`  
> 当前 Android 包：[植物亲本画报-v0.6.0.apk](植物亲本画报-v0.6.0.apk)（根目录安装副本 = GitHub Release 官方附件），**485,168 字节、v0.6.0 / versionCode 11**，SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`；本地同源草稿 APK 因构建时间戳不同，SHA-256 为 `47811969a03d5e6c1142c3e589b04c51d909b43c768b85c4b66df1038fd8bf44`  
> 更新源：公开仓库 `herobee919good-lab/qinben-poster`；Release `https://github.com/herobee919good-lab/qinben-poster/releases`；Pages `https://herobee919good-lab.github.io/qinben-poster/`  
> 本地旧发布包：`leaf3d-app/dist/` 仍保留 **v0.4.0** 历史发布，不参与 v0.6.0 的 GitHub 自动更新链路  
> 当前视觉主题：「轻量分组卡片 + 毛玻璃」  
> 历史逐轮记录：[交接说明.md](交接说明.md)、[NOTES-历史记录.md](NOTES-历史记录.md)  
> 本轮实现前备份：[backups/update-20261231/](backups/update-20261231/)

## v0.6.0：GitHub Releases + Pages 自动更新

- **Android 强制更新**：`MainActivity` 在启动/回到前台时接入 `UpdateManager`，读取 Pages 的 `latest.json`；`versionCode` 更高即进入不可取消的「需要更新」原生界面，无手动检查入口、无「稍后」。下载走系统 `DownloadManager` 到应用专用目录；安装前核对文件大小、SHA-256、包名、versionCode 与 APK 签名证书是否与已安装应用一致，任一失败即删除并拒绝安装。凭据不足时引导开启「安装未知应用」权限；取消系统安装后仍停在强制入口，不能继续旧版。为保护未导出的画布，若回到前台时检测到仍有内容，则强制入口推迟到下一次冷启动。强制版本持久化到 SharedPreferences，断网/重启旧版不能绕过；用户仍可退出 App。
- **权限/组件**：Manifest 仅新增 `INTERNET` 和 `REQUEST_INSTALL_PACKAGES`，不申请存储/相册权限；新增只读、`exported=false` 的 `UpdateFileProvider`（authority `com.jiawei.qinben3d.updates`）把应用专用更新目录中的目标 APK 临时授权给系统安装器。`UpdateManager` 使用 `DownloadManager.VISIBILITY_VISIBLE` 且 `setVisibleInDownloadsUi(false)`：下载中可见进度通知，完成后不保留可直接打开安装器的完成通知，避免绕过应用内哈希/签名校验。
- **桌面端**：顶栏新增「检查更新」（`#checkUpdateBtn`），仅在点击时加载 Pages `latest.js`，校验 schema/appId/versionCode/Release URL 后展示纯文本更新说明与下载按钮；本地 HTML 不能自我替换，下载后需覆盖原文件并使用同一浏览器保留本机 LOGO/拓印。Android 页面通过 `.is-android-host` 隐藏该入口，适配器不提供手动检查桥接。页面加载时不发起网络请求。
- **安全边界**：Android 下载清单/APK 只接受 HTTPS Pages 与 `github.com/herobee919good-lab/qinben-poster/releases/download/...`；桌面和 Android 都校验更新清单字段；APK 最终仍由 Android 系统安装器确认签名并覆盖安装，不卸载应用、不清 IndexedDB。旧版 v0.5.5 不含更新器，需手动安装一次 v0.6.0，之后才能自动强制升级。
- **发布流水线**：[.github/workflows/release.yml](.github/workflows/release.yml) 在 `v*` 标签推送时校验标签/HTML meta/递增 versionCode/发布说明，运行清单单测、桌面更新测试、顶栏测试、Android 打包测试和静态校验，用 Actions Secrets 中的现有密钥构建签名 APK 并核对证书指纹，创建不可变 GitHub Release（APK、独立 HTML、`SHA256SUMS.txt`），随后部署 Pages（`index.html`、`latest.json`、`latest.js`）。配置与发布步骤见 [RELEASING.md](RELEASING.md)。
- **当前合同约定**：版本以根 HTML 的 `qinben-app-version`/`qinben-app-version-code` 与标签 `vX.Y.Z` 一致为准；`leaf3d-app/update-config.json` 记录 Release 仓库、Pages 地址和公开签名证书指纹；不要提交 keystore、`keystore.properties`、`.toolchain`、草稿/发布 APK 或测试产物。

**v0.6.0 实际发布验证（2026-12-31）：**

- GitHub Actions run [52974088084](https://github.com/herobee919good-lab/qinben-poster/actions/runs/52974088084) 最终成功：构建/测试/清单生成/创建 Release/Pages 部署均通过。部署标签 `v0.6.0` 前曾在 `github-pages` 环境增加 `v*` tag 分支策略（原仅 main）。
- GitHub Release `https://github.com/herobee919good-lab/qinben-poster/releases/tag/v0.6.0` 已创建，附件 APK 485,168 字节、官方 SHA-256 `7ae75b87…2d90f7`，独立 HTML 854,817 字节、SHA-256 `69b032fc…e68340`，另有 `SHA256SUMS.txt`。Pages `index.html` 与 Release HTML 字节一致，`latest.json` / `latest.js` 均返回 200，versionCode 11。
- Androidbox Main（Android 16）：官方 v0.6.0 覆盖 v0.5.5 成功，系统 versionCode 11 / versionName 0.6.0，日志 `Loaded HTML build=0.6.0|11 installed=0.6.0|11`。Android 页面 `#checkUpdateBtn` 计算样式 `display:none`，无手动检查桥接。
- 强制更新实测：用同签名、更新逻辑相同的本地调试测试包 `versionCode 10`（不发布）预置 2 条母本拓印记录后启动，正式 Pages `latest.json` 触发标题「需要更新到 v0.6.0」的不可取消原生界面（仅「立即更新」，无「稍后」）；按返回键后界面仍在且 MainActivity 保持前台。点击「立即更新」经系统 `DownloadManager` 下载 485,168 字节的正式 APK；网络通过校验后应用显示「更新已下载」并提示哈希/版本/签名校验通过，点「安装更新」→ 系统安装器「Do you want to update this app?」→「Update」。安装后系统 versionCode 11、非 debuggable（官方 Release），随后用同签名调试包检查 IndexedDB：2 条母本拓印记录仍为 2 条，数据保留。强制界面截图 `test-artifacts/update-force-dialog.png`、UI XML `test-artifacts/update-force-dialog-ui.xml`。
- 模拟器环境注意：默认网络因无法访问 Google 探测服务被 Android 标为 `PARTIAL_CONNECTIVITY`，`DownloadManager` 会等待网络通过验证（应用进度停在「正在下载 0 B」）；在测试模拟器关闭 captive portal 探测并重新连接后网络变为 `VALIDATED`，下载立即完成。真机正常已验证网络不受此影响；应用未另设下载超时，这是后续可优化点。
- 桌面端真实 Pages 检查：本地 `亲本画报.html` 无网络拦截打开后点击「检查更新」，只请求 `https://herobee919good-lab.github.io/qinben-poster/latest.js?ts=...` 并提示「已是最新版本」，无弹层、无页面错误。新版本提示与下载链接由 `tests/run-update-check.mjs`（13/13）拦截模拟验证。

### 用户反馈：安装后系统应用信息仍显示 0.5.5（2027-01-02，已由用户确认解决）

- **用户反馈**：用户指向根目录 `植物亲本画报-v0.6.0.apk`，称安装完成后在手机「设置 → 应用 → 植物亲本画报」的版本信息里仍显示 **0.5.5**（不是仅安装器弹窗显示旧版）。
- **文件复核**：再次核对本地该 APK 为 485,168 字节、`versionName=0.6.0`、`versionCode=11`、SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`，与 GitHub Release 和 Pages 清单一致；v0.5.5 为 468,785 字节、code10、SHA-256 `652ebf69…1cedec`。两个 APK 包名均为 `com.jiawei.qinben3d`，签名证书均为 `c28abf60…8d8b3`，Androidbox 上 v0.6.0 覆盖 v0.5.5 后系统显示 0.6.0 / code11，说明本地构建与覆盖安装链路本身正常。
- **排查建议**：请用户核对手机上实际打开的文件大小（旧 468,785 / 新 485,168 字节）和文件名、安装器最后是否提示“应用已安装”、是否删除过手机中的旧 APK、是否存在应用分身/多用户/两个同名应用；并再次提醒**只覆盖安装，不卸载旧 App**，以免丢失本机 LOGO 与拓印数据。模拟器用文件管理器打开新包时安装器仅显示“Do you want to update this app?”，不同厂商安装器是否显示版本不可一概而论，因此不能只凭安装器页面判断实际安装的是哪个包。
- **结果**：用户随后回复「已解决」。根因未进一步说明，未确认最终是旧安装包、传输/选文件问题、安装未完成还是设备侧缓存；本轮没有修改 HTML、构建脚本、APK、GitHub Release 或 Pages 产物。若再次出现，应先以手机系统应用信息里的包名/`versionCode` 与安装日志确认实际安装的 APK，再决定是否修复。

## 一、项目概览与当前状态

《植物亲本画报》是一个**单文件、可离线打开**的浏览器海报编辑器，包含「亲本画布」「文案」「背景」「多叶画布」「母本拓印」五个栏目，并在亲本画布和多叶画布上提供 3D 预览与 Live 图导出。

- **唯一网页成品**：根目录 `亲本画报.html`。桌面浏览器与 Android APK 共用同一个网页，Android 打包时仅额外注入保存适配器。
- **主流程**：上传或编辑素材 → 调整画布、文案、背景 → 实时预览 → 导出海报。
- **普通导出**：9:16、1440 × 2560 PNG；当前画布开启 3D 后，同一按钮改为导出 1080 × 1920、3 秒的 Live 图（Motion Photo JPG）。
- **手机布局**：保留预览与栏目导航；编辑内容在控制台滚动区内滚动；导出栏位于编辑内容最末尾并贴滚动区底边，不在屏幕上固定悬浮。

### 当前产物

| 项目 | 当前状态 |
| --- | --- |
| 网页成品 | `亲本画报.html`：854,817 字节、16,894 行；SHA-256 `69b032fc…e68340` |
| Android 打包网页 | `web/leaf3d.html` 与 `android/assets/www/index.html` 字节一致：857,746 字节、16,973 行；SHA-256 `248115abcf49d60c1d0bf2c75d7c87b8a0a1b7a991508375f46cacf8c4b525b6` |
| 当前 Android 包（官方 Release / 根目录副本） | `植物亲本画报-v0.6.0.apk`：485,168 字节、v0.6.0 / versionCode 11；SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`，与 GitHub Release 附件一致 |
| 本地同源草稿 APK | `draft-apk-v0.6.0-from-root/qinben-3d-v0.6.0-release.apk`：485,168 字节；SHA-256 `47811969a03d5e6c1142c3e589b04c51d909b43c768b85c4b66df1038fd8bf44`（仅构建时间戳不同） |
| 当前构建元数据 | `draft-apk-v0.6.0-from-root/build-info.json`：1,013 字节；SHA-256 `90375a90a2df2971f00fcc5d6c8e00ef26b1452be090ec5c761735d66e331157`，记录源/适配器/网页/本地 APK 哈希、版本、Pages 清单地址与 Release 仓库 |
| 当前适配器 | `leaf3d-app/web/android-adapter.js`：2,884 字节；SHA-256 `9fa68043e16e615b3d1eace0a17eb548788b38ec0453fcce54b35f92e60e67c5`，新增 Android 宿主标记以隐藏桌面检查更新入口 |
| 当前 Android 验证 | Androidbox Main（Android 16）已完成官方 v0.6.0 覆盖 v0.5.5、强制更新界面、返回键不可关闭、DownloadManager 下载、系统安装器覆盖安装与 IndexedDB 数据保留验证；模拟器最终已安装官方 v0.6.0（验收后停止） |
| 发布状态 | v0.6.0 通过 GitHub Release + Pages 发布；Actions run 52974088084 成功；Android 自动强制更新、桌面手动检查；`leaf3d-app/dist` 的本地 v0.4.0 历史包保持不变；真机未验收 |

**APK 身份提醒：** 当前唯一官方发布包是 **v0.6.0 / versionCode 11 / 根目录 `植物亲本画报-v0.6.0.apk`**，与 GitHub Release 附件一致（SHA-256 `7ae75b87…2d90f7`）；本地同源草稿 APK 仅用于构建验证，因构建时间戳不同哈希为 `47811969…8bf44`。v0.5.5 及更早旧草稿仅作历史/回退；v0.5.5 没有更新器，必须手动安装一次 v0.6.0 才能接入强制更新。旧草稿不得误装为当前版。

**构建脚本状态：** `build-apk.ps1` 默认 `-VersionName 0.6.0 -VersionCode 11 -OutputDir draft-apk-v0.6.0-from-root`，始终读取根目录 `亲本画报.html`、打印并校验源绝对路径与构建前后哈希；构建时强制校验页面 `<meta name="qinben-app-version/code">` 与参数一致，读取 `update-config.json` 生成 `UpdateConfig.java` 注入 Pages 清单地址与 Release 仓库，并可用 `-UpdateManifestUrl` 覆盖；成功后将 `build/base-unsigned.apk`/`base-aligned.apk` 中间包清理。脚本以 **UTF-8 BOM** 保存。`verify_static.py` 默认核对 v0.6.0 草稿。

### 历史记录：安装器仍显示 0.5.4（v0.5.5 阶段，已由 v0.6.0 更新器替代）

- **用户反馈**：安装 APK 后安装器界面仍显示 **0.5.4**。追问确认：看到版本的位置是「安装器界面」；实际点击的文件名「不确定/其他」；安装结果「没注意或不确定」。
- **当时产物复核**：根目录当时只有一份 `植物亲本画报-v0.5.5.apk`（468,785 字节、SHA-256 `652EBF69C8C40B0E399EE14574CE13E2889AAC44EA63317E1A45FC229C1CEDEC`），`aapt2 dump badging` 读出 `package='com.jiawei.qinben3d' versionCode='10' versionName='0.5.5'`；草稿目录 `qinben-3d-v0.5.5-release.apk` 与根目录副本哈希一致。旧 v0.5.4 包（468,784 字节、versionName 0.5.4 / versionCode 9）只存在于 `leaf3d-app/backups/apk-history/`（草稿目录与 `植物亲本画报-v0.5.4.apk` 两份）。
- **结论**：安装器页面显示的是所选 APK 的 Manifest `versionName`。本次显示 0.5.4，说明当时选中的是旧 v0.5.4 包，不是当前的 v0.5.5 包；v0.5.5 文件本身版本正确。
- **已排查**：电脑 `Downloads`、`Desktop`、`Documents`、`OneDrive` 等用户目录未发现近期 qinben/亲本 APK 副本；旧包可能来自手机「下载」目录中的旧文件，或聊天记录里之前的 v0.5.4 文件卡片。
- **后续**：当时提出的 v0.5.6 纯版本方案未执行；随后用户改为要求 GitHub 自动更新并批准 v0.6.0 / versionCode 11，自动更新器现已上线，旧安装器误选旧包的问题由自动更新链路消除。
- **用户侧确认方法**：只安装最新消息的 `植物亲本画报-v0.5.5.apk`，安装器界面应先显示 **0.5.5**；如仍显示 0.5.4，请取消并删除手机下载目录里的旧包，或提供安装器截图/文件名排查。覆盖安装即可，不要卸载旧 App（会清掉本机 LOGO 与拓印数据）。若 v0.5.5 安装器仍显示 0.5.4，则说明手机选中的仍是旧文件，不是当前包。

### 上一轮 v0.5.5 验证结果（历史记录，v0.6.0 见顶部新增验证）

| 项目 | 当前结果 |
| --- | --- |
| 根目录 3D 回归 `tests/run-3d-merge.mjs` | **51 / 51 通过** |
| 根目录 P0 `tests/run-regression.mjs` | **179 / 187 通过**；8 个失败均为既有过期断言，不是新回归 |
| 根目录预览/手势/拓印提示 `tests/run-preview-tweaks.mjs` | **46 / 46 通过**（本轮由 44 增至 46，新增斜向触摸滑动与单框进度断言） |
| 根目录图片导入定向 `tests/run-import-pipeline.mjs` | **20 / 20 通过**（本轮由 18 增至 20，新增 Worker/主线程回退一致与 Worker 构造失败回退） |
| 根目录母本拓印管理定向 `tests/run-imprint-management.mjs` | **33 / 33 通过**（新增触摸跨卡区间补选、拖后立即点击/全选、长按不松手起拖、滚动保持与边缘自动滚动、松手停止等 10 项） |
| 根目录自定义背景定向 `tests/run-custom-bg.mjs` | **36 / 36 通过**（本轮未改，沿用上一轮结果） |
| 根目录顶栏反馈按钮 `tests/run-topbar-feedback.mjs` | **17 / 17 通过**（本轮未改，沿用上一轮结果） |
| Android 打包页/保存桥接 `leaf3d-app/tests/run-android-package.mjs` | **13 / 13 通过**（针对重打包后的 v0.5.5 网页） |
| Android 静态核对 `leaf3d-app/tests/verify_static.py` | 对 v0.5.5 草稿**全部通过**（根目录来源、版本 meta、适配器、APK 内网页、五栏目、版本 10、新拖选函数标识、权限、`dist` 未覆盖） |
| APK 签名 | v3 有效、匹配的 v4 `.idsig` 有效，证书 SHA-256 仍为 `c28abf60…8b3` |
| Androidbox 模拟器实际运行 | Androidbox `Main`（Android 16）：v0.5.5 最终包覆盖安装在 v0.5.4 上并保留 3 张照片；选择模式内实测长按拖选、拖后立即点击；普通图库长按不松手直接拖选同样通过；返回键分层正常；真机未测 |
| 页面错误 / 控制台错误 / 外部请求 | 当前定向套件中为 0（Android 保存失败用例排除模拟的预期失败日志） |
| 真实手机 / 小红书发布验收 | **当前 v0.5.5 完整版尚未完成** |

以上为 v0.5.5 阶段的历史验证结果，不代表 v0.6.0；当前结果以顶部 v0.6.0 验证与 `RELEASING.md` 为准。本地 `dist` 的 v0.4.0 历史包未改动。

## 二、现在已实现的功能

### 1. 全局界面、输入与手势

- 预览随窗口尺寸自适应；当前无横向溢出。顶部只显示中文主标题「植物亲本画报」；英文副标题及 `.brand-sub` 已删除。
- **长按 UI 文字不选中**；输入框/textarea/select/contenteditable 保持可选、可编辑。顶栏右侧操作区包含桌面端 `#checkUpdateBtn`「检查更新」与 `#feedbackSponsorBtn`「反馈·赞助」（Android 通过 `.is-android-host` 隐藏前者）；点击反馈按钮复制微信号 `jiawei95m`，提示「已复制微信账号」，失败走 `execCommand` 回退，不弹窗、不跳外链。
- **五栏目左右滑动切换（本轮重做触摸路径）**：
  - 触摸使用独立 `touchstart/touchmove/touchend/touchcancel` 路径（`window` 捕获阶段，`touchmove` 为非被动监听）；鼠标/触控笔继续使用原 pointer 路径。
  - 触摸识别距离 **12 CSS px**、鼠标仍为 18px，横向占优条件 `|dx| > |dy| × 1.2`。达到阈值并锁定横向后立即切栏，并在余下触摸移动中 `preventDefault()`，防止 Android WebView 先把斜向手势接管为 `pan-y` 滚动而发出 `pointercancel`。
  - 竖向占优时直接放弃且不阻止默认行为，原生滚动继续；多指触摸取消本次手势；同一手势只切一次，按栏目顺序首尾循环（左滑 = 下一栏目，右滑 = 上一栏目）。
  - 起点仍覆盖控制台空白、按钮、上传卡片、内容卡片等；输入框/textarea/select/contenteditable、`.bg-selector`、滚动条起点继续排除；放大预览、导出中、3D 忙碌、弹层打开时不触发。识别后继续抑制合成 click，避免误触上传/打开弹层。
  - `.console` 保留 `touch-action: pan-y` 与 `overscroll-behavior-x: none`，不改布局。

### 2. 预览、画布操作与放大预览

- 照片、亲本标注和多叶叶片支持拖动、拖角缩放、旋转手柄、滚轮缩放、`Shift` + 滚轮旋转、方向键微调（`Shift` 加速）。
- 亲本画布右侧属性面板整块已删除；放大预览中选中照片显示 × 与「恢复默认」，选中母本/父本标注显示「恢复默认位置和字号」。
- 预览区右下角唯一横向工具胶囊 `#previewTools`：左段 3D 开关 `#photo3dLauncherBtn`，右段「放大预览 / 退出放大」`#previewExpandBtn`；放大预览中仍可从同胶囊开启 3D。
- 旋转圆钮视觉外径为 `--canvas-action-size` 的 80%（桌面约 24px、触屏约 28.8px），命中半径保持原尺寸。

### 3. 亲本画布

- 四个图层：母本照片、父本照片、母本转色图、父本转色图；四个空槽可导入，空槽不进入导出。
- 母本/父本导入或替换先复位该方三项标注；本机来源解除旧拓印关联；拓印来源填入名称并记录关联，后续改名同步。另一方和其他文案不变。
- 转色图初始未启用，导入后贴靠对应亲本右下角。新导入照片统一经过 `prepareImportedPhotoCanvas()` 的透明底清理与主体紧裁；完全不透明照片仅在四周为均匀近白纯底时裁去留白。

### 4. 文案、厂牌名与 LOGO

- 文案分母本标注、父本标注、厂牌名、新品命名四组；母本/父本标注可拖动位置、调整字号。
- 「恢复文字」恢复当前分组默认文案及位置/字号；「删除文字」只清空当前分组。日期自动读取系统日期。
- 内嵌默认 LOGO；支持上传 JPG/PNG/WebP 自定义 LOGO 并保存到本地浏览器；「清空LOGO」只清当前页面不删保存记录；深色背景自动反色。
- 导出按钮常驻文案只有「导出高清海报」/「导出 Live 图」，无格式后缀，两态文字盒宽度与横宽一致。

### 5. 背景与「风格自定义」

- 四种内置背景固定顺序：柔光棚拍、暗黑丝绒、实验蓝晒、赛博朋克；四格横幅可直接左右滑动选风格并连续跟随标签、松手吸附。
- Canvas/HTML/CSS 自定义背景应用时缓存为静态位图，预览、拖拽、导出、3D 不重跑用户代码；代码未变时复用缓存。代码仍经 `new Function`，未真正隔离。
- 「复制提示词」保持 1,682 字、28 行版本；开头为「我的风格需求：」，含性能与兼容约束（禁止全幅逐像素噪点、小纹理 `createPattern` 等）；复制失败显示备用框。

### 6. 多叶画布

- 批量导入多张叶片（无硬上限），本机多选、从拓印多选、拖拽导入；采用叠叶瀑布排列，可随机排列后手动调整。
- 侧栏不显示叶片缩略图；选中叶片显示上移、下移和右上角圆形 ×（`aria-label="删除所选叶片"`），随叶片移动/缩放/旋转定位；顶/底层相应按钮禁用。
- 照片、缩放、旋转和层序进入 3D 时直接沿用；「清空照片」不影响亲本画布。

### 7. 母本拓印（v0.5.3 管理增强）

- 本地照片档案，不自动进入海报；主栏整合卡片最多显示最新三张，空位显示导入图标，底部「展开全部母本图」。
- **读取进度只属于发起导入的入口**：
  - `state.imprints.busyOrigin` 记录 `{ kind: 'quick', slotIndex } | { kind: 'viewer' } | { kind: 'detail' }`。点击主栏第 N 个空框时通过 `openImprintQuickImportPicker(slotIndex)` 记录来源，并写入 `data-slot-index`。
  - 主栏只有该索引的 `.imprint-quick-import` 显示「正在读取照片… / 读取 i / N…」，`aria-busy="true"`，`aria-label/title` 同步进度；其余空框保持加号、标签隐藏、`aria-busy="false"`、正常 aria-label。导入期间仍全部禁用，防止并发，但不显示进度文字。
  - 从「所有母本照片」弹窗导入时只在弹窗导入格显示进度，底部主栏不显示进度；照片详情「更新照片 / 溯源母本」只在详情区显示自身忙状态。
  - 完成或失败在 `finally` 清空 `busyOrigin/busyLabel` 并重新渲染；主栏仍最多三张，批量导入一次落到最新三张。空闲不新增常驻文案。
- 每张主照片最多一张母本溯源和一张父本溯源；溯源不计数量、不进入海报/导出，删除主照片或菜单级联删除。
- **返回键分层**：`QinbenHandleBack()` 现依次检查二级菜单删除确认框、批量删除确认框、图片来源/选择弹层、「所有母本照片」弹窗、放大预览。图库返回直接关闭弹窗；选择模式返回先退出选择；详情且从图库进入先回图库；重命名先失焦；忙碌时只消费不关闭。Androidbox 已实测按系统返回键关闭弹窗后仍在 `MainActivity`。
- **「所有母本照片」批量删除与拖选（v0.5.5 修复）**：图库增加「批量选择」入口；选择模式三列卡片显示选中勾，标题变「选择照片」，底部「取消 / 全选本组 / 删除已选 N 张」；点击切换选中。长按约 300ms 后拖动（含从普通图库长按不松手直接起拖）按列表 DOM 顺序把起始卡到当前命中卡之间的照片**连续加选**，快速/斜向拖动不漏中间照片，回拖不取消（仍为只加选）；`setPointerCapture` 在容器上保持触摸指针，普通图库长按起拖时**先不重排网格**，原地用 `.is-drag-selected` 高亮，松手后再切入选择模式，避免导入格消失导致照片换位。拖选/长按松手只一次性拦截该手势的 `isTrusted` 合成 click，任何新的 `pointerdown` 立即清除抑制标记，不再用 500/800ms 时间窗吞掉下一次真实的卡片点击、全选或取消。滚动后长按进入选择模式保持 `scrollTop`；拖到滚动区上下边缘 48px 内以 rAF 自动滚动（3–14px/帧）并继续加选，松手/取消/关闭弹窗立即停止。网格 `touch-action: pan-y`，选择/拖选时拦截照片卡 `contextmenu`/`dragstart`；未满 300ms 的快速拖动仍走滚动且不阻止默认行为。跨分组保留选择；删除前弹出独立确认框，确认后逐张删除主记录（含 `lineage`）并释放 URL，部分本机删除失败仍明确提示「下次打开可能仍出现」。返回键在确认框、选择模式、图库详情、普通图库之间逐层消费。
- **「从母本拓印选择」UI**：复用图库的三列 `.imprint-viewer-grid`、`.imprint-group-bar`、照片卡片/名称蒙层/选中勾；选择页只读分组栏（仅切换，不能改/删/加菜单），分组切换保留已选 ID；亲本空槽单选、多叶画布多选，底部确认文案不变；旧二列 `.import-picker-*` 样式和 DOM 已移除。
- **主档案去重**：`addImprintFiles()` 与 `updateImprintPhoto()` 在写入前比较内容指纹（`contentKey`：纯 JS 双哈希 + 字节长度，命中后再做完整字节比较），跨所有抽屉分组生效；同批重复跳过并计数。提示增加「跳过 N 张重复照片」，全部重复时明确「已在母本拓印中」；旧记录缺少 `contentKey` 时加载后后台计算并回写，首次导入会等待计算完成；`update` 与别的记录重复时拒绝并保留原照片。溯源照片允许跨记录复用同一照片；历史重复记录不自动删除，需用批量删除人工清理。
- IndexedDB 版本仍为 5；v2/v3/v4 升级迁移规则、菜单「抽屉N」、更新照片保留 ID/名称/创建时间/分组/溯源、保存到本地 PNG 契约均未改。

### 8. 3D 预览与 Live 图

- 亲本和多叶共用唯一 3D 开关；3D 只作用于当前画布，在两画布间切换自动退出；仅在文案/背景/拓印等不改变当前画布的标签间切换时保留。
- 固定参数：立体强度 200%、叶片厚度 70、3 秒无缝循环自动轻摆。
- 3D 开启时清空选择、停用照片拖动/缩放/旋转/删除；拖动预览改为改变视角；退出恢复 2D 与原选择。
- 导出 Live 图生成 1080 × 1920 封面 + 1080 × 1920、30fps、3 秒、90 帧 H.264 视频并写入 Motion Photo XMP；WebCodecs 优先，MediaRecorder 回退，两者都不能用时明确报错。

### 9. 导出、保存与 Android 桥接

- 普通导出固定 1440 × 2560 PNG（`hzhb<时间>.png`），当前画布；支持 File System Access 目录直存与下载回退。
- Live 图固定 1080 × 1920 JPG（`hzhb3d<时间>.jpg`），普通浏览器下载。
- 根目录可选宿主钩子 `window.QinbenHost.saveBlob(blob, fileName)`；Android 适配器提供分块保存、失败 abort、返回键内容保护 `QinbenPosterHasContent`；PNG 保存到 `Pictures/亲本画报/`，Live JPG 到 `Pictures/亲本画报3D/`。
- 物理/手势返回键先调 `window.QinbenHandleBack()`：依次消费更新弹层、删除确认框、图片来源/选择弹层、母本拓印图库/选择模式/详情、放大预览；没有弹层时才走内容保护退出确认。Android 的强制更新界面是原生 AlertDialog，由系统返回键规则处理且不可取消。
- 用户数据持久化仍只有：自定义 LOGO、母本拓印菜单/照片、导出文件夹句柄；整张海报、文案、背景、3D 状态不自动保存。自动更新新增的 `qinben_updates` SharedPreferences（强制版本、下载任务状态）与应用专用目录中的更新 APK 不属于用户作品数据，更新安装后清理。

### 10. 视觉主题：轻量分组卡片 + 毛玻璃

- 暖纸底 `#f1eee9`；顶栏/控制台/卡片/工具胶囊/导出栏/弹层/Toast 分别使用毛玻璃层；主绿 `#256b48`、深绿 `#1b5137`、危险红 `#b3412f`。
- **层叠硬约束**：`.app` 不得加入 `isolation`、`transform`、`filter`、`perspective` 等会建立层叠上下文或包含块的属性；fixed 的 `.stage.is-preview-expanded`（z-index 80）必须位于根层级、`.app` 外的 `#previewBackdrop`（z-index 70）之上；不得恢复 `.app::before/.app::after` 负 z-index 柔光。

### 11. App 图标、应用名、Android 打包与自动更新

- 图标套件 `LOGO-AppIcon/` 与 ZIP 保持；桌面 HTML 内嵌 favicon / apple-touch-icon；应用名「植物亲本画报」。
- 包名 `com.jiawei.qinben3d`，minSdk 29、targetSdk 36；Manifest 只声明 `INTERNET` 与 `REQUEST_INSTALL_PACKAGES`，不申请存储/相册权限；签名密钥/TAG/UA 未变。
- **Android 当前唯一网页来源是根目录 `亲本画报.html`**。`web/build_web.py` 二进制读取并在唯一 `</body>` 前注入一次 `web/android-adapter.js`，输出 `web/leaf3d.html` 与 `android/assets/www/index.html`（字节一致）。
- `leaf3d-app/dist` 仍为本地历史 v0.4.0，不参与 GitHub 自动更新；当前官方版本是 GitHub Release `v0.6.0` / code11。
- `build-apk.ps1` 支持 `-VersionName/-VersionCode/-OutputDir/-UpdateManifestUrl/-DebugBuild/-SkipWeb`，默认输出 v0.6.0/code11 到 `draft-apk-v0.6.0-from-root`，默认不写 `dist`；读取 `update-config.json` 生成 `UpdateConfig.java` 注入 Pages `latest.json` 地址与 Release 仓库，打包时校验页面 meta 版本与参数一致，成功签名后清理 `build/base-unsigned.apk`、`build/base-aligned.apk` 中间包；脚本保持 UTF-8 BOM。
- **WebView 当前资源保证**：`MainActivity` 设 `LOAD_NO_CACHE`，启动 `loadUrl` 前 `clearCache(true)`（仅清资源缓存，不清 IndexedDB/localStorage/LOGO/拓印档案），并在 `shouldInterceptRequest` 对 `file:///android_asset/www/index.html` 直接返回当前 APK 的 `assets/www/index.html` 流；安装新包后不会继续显示 WebView 缓存的旧 HTML。
- **版本身份**：根 HTML 的 `<meta name="qinben-app-version" content="0.6.0">` 与 `<meta name="qinben-app-version-code" content="11">`；`onPageFinished` 读取 meta 并输出 `Loaded HTML build=0.6.0|11 installed=0.6.0|11`，不一致时 logcat 报错并提示「页面版本与安装包不一致，请重新安装最新 APK」。正常匹配时无新增可见提示。
- **自动更新组件**：`UpdateManager` 负责 Pages 清单检查、版本节流、强制更新原生界面、DownloadManager 下载与进度轮询、安装前大小/SHA-256/包名/versionCode/签名证书校验、系统安装器拉起与权限引导；`UpdateFileProvider`（`exported=false`、`grantUriPermissions=true`）只读暴露应用专用更新目录中的 `qinben-update-<versionCode>.apk`。更新成功由系统覆盖安装并保留应用数据；`v0.5.5` 及更早版本无更新器，需先手动安装一次 v0.6.0。
- **发布关系**：v0.5.0–v0.5.4 旧草稿 APK 已归档 `leaf3d-app/backups/apk-history/`；本地活跃草稿目录为 `draft-apk-v0.6.0-from-root/`，根目录 `植物亲本画报-v0.6.0.apk` 为 GitHub Release 官方附件的安装副本；`植物亲本画报-v0.5.5.apk` 保留作旧版历史对照。

### 12. 图片导入性能与去底/紧裁（本轮改为 Worker 优先）

- **Worker 优先**：`preparePosterPhoto()` / `prepareImprintAsset()` 在检测到 `Worker + OffscreenCanvas + createImageBitmap` 时，把整张文件交给内联 Blob Worker（不新增网络请求/外部脚本）。Worker 内执行：
  1. **文件头优先读尺寸**：`readImageDisplaySize()` 先走 JPG SOF/EXIF Orientation、PNG IHDR、WebP VP8/VP8L/VP8X 文件头解析；仅文件头无法确定或带未解析 EXIF/eXIf 时才回退 `ImageDecoder` 读取元数据，不再先为读尺寸创建解码器再完整解码。
  2. `createImageBitmap` 按目标长边（亲本 2400、多叶 1600、拓印 1600）解码，`resizeQuality:'high'`；缩放参数不支持/失败时回退旧 `createImageBitmap` 或 `<img>` 完整解码路径，行为兼容。
  3. 用 `OffscreenCanvas` 执行 `prepareImportedPhotoCanvas()`：一次 `getImageData` 完成透明 profile、去底/回退紧裁、近白不透明主体裁切。不透明主体 8 邻域判定由逐像素二遍扫描改为**按 32 位行位集扩展并取邻域交集**，保持阈值、比较顺序、裁切边距和输出字节一致。
  4. 拓印在 Worker 内用 `OffscreenCanvas.convertToBlob({type:'image/png'})` 并发生成主图/缩略图两张 PNG；IndexedDB 写入仍在主线程，保留 `saved:false` 与「未能保存到本机」提示。
- Worker 通过 transferable **ImageBitmap** 返回亲本/多叶结果，主线程直接将其作为 `displayCanvas`（只用于 `drawImage`/宽高，不调用 `getContext`），不额外拷贝；profile 与 thumbnail rect 元数据回传后写入主线程 WeakMap 缓存。主线程仍执行 `drawThumb`、`fitLayerToSlot`、`requestRender` 等轻量 UI 流程。
- **回退**：`Worker` 不可用、构造失败、Worker 运行时报错/超时（60 秒）、`OffscreenCanvas` 或 Worker 内 `createImageBitmap` 不可用，均自动转 `prepareImprintAssetLocal()`/现有主线程同步路径；错误提示、全透明判定、类型/48MB 限制不变。`window.__QinbenDisableImportWorker = true` 可在测试中强制主线程路径。在打开文件选择器时调用 `warmPhotoImportWorker()` 预热 Worker（真实用户选图时间可覆盖启动开销）。
- `window.QinbenImportTimings` 仍为只读数组、最多 200 条、字段 `id/kind/stages/decode/startedAt/total/outcome` 保持；新增 `runner: 'worker' | 'main'`。Worker 返回的 `decode/analyze/crop/encode` 阶段毫秒写回主线程 timing；`save` 仍由主线程记录。
- 主线程回退路径继续使用 `loadSourceCanvas()` + `prepareImportedPhotoCanvas()`；LOGO/品牌透明裁切仍走旧逻辑；`updateImprintPhoto` / `addImprintTracePhoto` 也使用 `prepareImprintAsset()`，因此会走 Worker 优先；旧拓印缩略图 `upgradeSavedImprintThumbnail()` 仍在主线程。
- 记录结构与 IndexedDB v5 未改；拓印仍保存 PNG，不降低长边尺寸，不改变裁切/去底结果。

**本轮性能实测（桌面 headless Chrome，合成 12MP/48MP JPEG，3 次中位数，单位 ms）：**

| 场景 | 同机旧版（本轮备份） | 最终 Worker（选取器预热 300ms） | 最终强制主线程 | 结论 |
| --- | --- | --- | --- | --- |
| 亲本 12MP | 198 | 203 | 185 | 总耗时接近，Worker 略慢；主线程回退约 -6.6% |
| 多叶 12MP | 122 | 132 | 112 | 总耗时接近，Worker 略慢；主线程回退约 -8.2% |
| 拓印 12MP | 168 | 179 | 176 | 差异在波动范围，PNG 编码仍是主要成本 |
| 亲本 48MP | 306 | 333 | 312 | 总耗时接近，Worker 略慢 |

- **不能据此宣称端到端总时长下降 30%**：本轮实际总耗时与旧版接近（主线程回退在亲本/多叶上略有改善，拓印和 48MP 波动），原计划中的 30% 目标未在桌面合成基准上达成。
- 确定收益是把解码、像素分析、PNG 编码移出主线程，导入期间 UI 可继续响应/显示进度；Android 模拟器已成功用系统选图导入且无 Worker 回退告警，但**尚未测量真机端到端耗时、内存峰值和主线程长任务**。若后续仍需显著缩短总时长，应针对真机上的解码/PNG 编码阶段继续优化（如硬件解码路径、进一步减少分析或评估更高压缩/优先级策略），而不是继续把桌面数据当真机通过。
- 基准文件：旧版 `test-artifacts/import-perf-mobile-fixes-old.json`；Worker `test-artifacts/import-perf-mobile-fixes-final3-worker.json`；主线程 `test-artifacts/import-perf-mobile-fixes-final2-main.json`；日志 `test-artifacts/import-opt-mobile-fixes-*.log`。

## 三、怎么运行

### 1. 直接使用网页成品

1. 双击或用较新的 Chrome / Edge 打开 [亲本画报.html](亲本画报.html)；无需安装依赖、启动服务器或联网。
2. 上传照片/批量添加叶片/建立拓印；在画布上拖动、缩放、旋转和排序；用控制台左右滑动切栏目（输入框内部与背景横幅除外）。
3. 点「导出高清海报」导出 1440 × 2560 PNG；需要 Live 图时点预览右下角胶囊左段「开启 3D」，再点「导出 Live 图」。
4. 顶栏右上角「反馈·赞助」复制微信号 `jiawei95m`。

### 2. 安装或构建 Android 验收包

- 当前本地验收安装包：[植物亲本画报-v0.5.5.apk](植物亲本画报-v0.5.5.apk)（根目录副本，与草稿目录 APK 同哈希）。包名/签名不变，versionCode 10 高于旧 v0.5.4（9）与 v0.4.0（4），可覆盖安装并保留应用数据；已在 Androidbox Main 实测覆盖安装后日志加载 `0.5.5|10`、3 张已存照片保留、选择模式与普通图库长按拖选、拖后立即点击、返回键关闭弹层，真机尚未验收。v0.5.0–v0.5.4 旧草稿已归档到 `leaf3d-app/backups/apk-history/`，不要误装。
- Android 10+ 可直接安装；不要为了“更新”卸载旧 App，卸载会清掉本机已保存的 LOGO、拓印等 WebView 数据。
- 当前已发布 Android 版仍是 `dist` v0.4.0；除验收外不得擅自发布或覆盖 `dist`。
- 全新构建网页（必须在 `leaf3d-app` 目录）：

```powershell
cd D:\ai项目 花柱画报\leaf3d-app
python .\web\build_web.py
```

- 构建当前默认草稿（PowerShell 5.1，脚本须保持 UTF-8 BOM）：

```powershell
cd D:\ai项目 花柱画报\leaf3d-app
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1
```

- 显式指定身份/输出目录：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1 -VersionName 0.5.5 -VersionCode 10 -OutputDir draft-apk-v0.5.5-from-root
```

- 调试包在命令末尾加 `-DebugBuild`，开启 WebView 远程调试。构建环境使用本机 Windows PowerShell 5.1、Python、`.toolchain` 中 JDK 17、Android SDK Platform 36 与 Build-Tools 36.0.0；Node.js 22+ 与 Chrome/Edge 用于测试。

**构建说明：** 本轮改 `build-apk.ps1` 默认版本/输出目录并保持既有守卫；脚本仍锁定根目录 HTML、校验源地址与构建前后哈希、默认不写 `dist`。若控制台报 `Root HTML not found: ...浜叉湰...`，是脚本 BOM 被工具保存掉了，不是文件丢失；重新以 UTF-8 BOM 保存即可。正式发布仍必须显式指定 `-OutputDir dist`，当前未获发布确认。

### 3. 运行测试与基准

环境：Node.js 22+、本机 Chrome 或 Edge；测试只用 Node 内置能力，不需要 `npm install`。在项目根目录执行：

```powershell
cd D:\ai项目 花柱画报
node tests/run-regression.mjs
node tests/run-3d-merge.mjs
node tests/run-preview-tweaks.mjs
node tests/run-import-pipeline.mjs
node tests/run-custom-bg.mjs
node tests/run-topbar-feedback.mjs
node leaf3d-app/tests/run-android-package.mjs
python leaf3d-app/tests/verify_static.py
```

图片导入基准（只测量、不接固定回归；可选 `--runs=3 --large=1 --cpu=4 --runner=worker|main --poster=...`）：

```powershell
node tests/bench-import.mjs --label=after-worker --runs=3 --large=1 --runner=worker
node tests/bench-import.mjs --label=after-main --runs=3 --large=1 --runner=main
```

当前结果与说明：

- `tests/run-regression.mjs`（P0）：**179 / 187**。8 个既有过期断言未改：5 个多叶删除按钮旧文案/旧几何；3 个毛玻璃主题后未更新的视觉断言（缩略图 × 旧红 `rgb(200, 57, 63)`、桌面/手机随机排列与清空按钮仍期待纯白底）。不要为了制造全绿修改这 8 个旧断言。
- `tests/run-3d-merge.mjs`：**51 / 51**。覆盖五栏目、3D、Live 图、工具胶囊、放大预览、Esc 顺序、导出锁定、切画布/清空退出、主要视口布局、手机导出栏、0 错误/外部请求。
- `tests/run-preview-tweaks.mjs`：**46 / 46**。新增/更新：斜向触摸 `(14, 9)` 在 12px 锁定后立即切栏且同手势一次；竖向触摸未被 `preventDefault` 且保留 `touch-action:pan-y`；母本拓印只有发起第 3 个空框显示进度、其余隐藏标签且 `aria-busy=false`；弹窗导入只在弹窗导入格显示进度；读取进度推进仍只更新发起框；0 错误/外部请求。
- `tests/run-import-pipeline.mjs`：**20 / 20**。新增：Worker 与强制主线程回退输出逐字节一致并分别记录 `runner`；`window.Worker` 构造抛错时自动回退且结果一致。原 18 项继续覆盖旧实现对比、透明/白底/alpha-254、大图目标解码、EXIF 旋转、计时、拓印 PNG/IndexedDB 与保存失败。
- `tests/run-imprint-management.mjs`：**33 / 33**。新增 10 项：真实 CDP 触摸长按后一次跨到第 3 张补选 3 张、反方向同样补选、拖选松手立即触摸「取消全选本组」第一次就生效、拖后立即触摸已选照片可取消、普通图库长按不松手直接拖到下一张进入选择并加选 2 张、滚动后长按进入选择保持 `scrollTop`、松手后立即触摸另一张生效、未满 300ms 快速拖动不进入选择且触摸未被阻止、长列表拖到边缘自动滚动并加选视口外照片、松手后停止自动滚动；页面 build meta 断言改为 0.5.5/code10。原有点击切换、返回键、图库式选择页、批量删除、去重、溯源复用等继续保留；0 页面/控制台错误/外部请求。
- `tests/run-custom-bg.mjs`：**36 / 36**（未改）。
- `tests/run-topbar-feedback.mjs`：**17 / 17**（未改）。
- `leaf3d-app/tests/run-android-package.mjs`：**13 / 13**（针对 v0.5.5 打包网页；模拟 Android 桥接与返回钩子）。
- `leaf3d-app/tests/verify_static.py`：默认核对 v0.5.5 草稿并全部通过（根成品/打包 HTML/APK 内网页的版本 meta、五栏目/主题/滚动、源/适配器/网页/APK 哈希、versionName 0.5.5 / versionCode 10、含 `applyImprintDragRangeSelection`/`armImprintClickSuppression`/`startImprintDragAutoScroll` 的新功能标识、包名/权限/名称；`dist` 22 个文件未变）。
- 日志：`test-artifacts/imprint-drag-imprint.log`、`imprint-drag-preview.log`、`imprint-drag-import.log`、`imprint-drag-3d.log`、`imprint-drag-p0.log`、`imprint-drag-build-web.log`、`imprint-drag-apk-build.log`、`imprint-drag-static-verify.log`；Android 日志 `test-artifacts/imprint-drag-android-package.log`。
- 截图/运行证据：`leaf3d-app/test-artifacts/apk-v0.5.5-emulator-*.png`、`apk-v0.5.5-emulator-verification.txt`（含选择模式拖选、拖后立即点击、普通图库长按起拖、返回键）。

### 4. Androidbox 模拟器操作

```powershell
& 'D:\azmnq\androidbox-cli.exe' start Main
& 'D:\azmnq\androidbox-cli.exe' install Main 'D:\ai项目 花柱画报\植物亲本画报-v0.5.5.apk'
& 'D:\azmnq\androidbox-cli.exe' launch Main com.jiawei.qinben3d
& 'D:\azmnq\androidbox-cli.exe' screenshot Main 'D:\ai项目 花柱画报\leaf3d-app\test-artifacts\apk-v0.5.5-emulator-after-back.png'
& 'D:\azmnq\androidbox-cli.exe' stop Main
```

本轮模拟器实测：在已装 v0.5.4 上覆盖安装最终 v0.5.5，3 张已存照片保留；logcat 输出 `Loaded HTML build=0.5.5|10 installed=0.5.5|10`，`dumpsys package` 显示 versionCode 10 / versionName 0.5.5。① 选择模式内用 `input motionevent DOWN → sleep → MOVE → UP` 从第 1 张一次拖到第 3 张，OCR 显示「已选 3 张」，中间照片也被补选；② 拖选松手后在同一条命令内立即 `input tap` 第 3 张，显示「已选 2 张」，点击未被吞；③ 返回键退出选择模式后再按一次关闭图库，焦点仍是 `com.jiawei.qinben3d/com.jiawei.qinben3d.MainActivity`；④ 退出选择模式后在普通图库长按第 1 张不松手直接拖到第 3 张，OCR 显示标题「选择照片」、「已选 3 张」，松手后立即点第 3 张变为「已选 2 张」。验收后模拟器已 off。截图见 `apk-v0.5.5-emulator-select-mode.png`、`drag-select.png`、`drag-then-tap.png`、`longpress-entry-final.png`、`entry-drag-then-tap.png`、`after-back.png`。

**模拟器限制：** 系统照片选择器只能看到已进 MediaStore 的照片；用 `androidbox-cli shell` 写入 `/sdcard/Download` 后还需媒体扫描。`androidbox-cli shell Main uiautomator dump` 对 WebView 内部只显示整块 WebView，没有 DOM 文本节点，界面文字核对使用截图 + Windows OCR（临时脚本已清理）；系统照片选择器节点可用 `uiautomator dump` 通过 base64 读回。模拟器仅 3 张照片，本轮实测覆盖选择模式拖选、拖后立即点击、普通图库长按起拖与返回键；长列表滚动保持、边缘自动滚动与去重由桌面 Chrome 定向套件验证。

### 5. 验收截图与图标套件

- 验收截图目录：`test-artifacts/验收截图/`（旧功能截图保持；本轮新增/更新 21、26、27 等手机滑动与拓印进度样例以测试生成结果为准）。
- 图标套件只检查、不改文件：`python .\test-artifacts\validate_app_icons.py`。
- 重新生成图标前源图必须在 `C:\Users\58344\Desktop\LOGO.png`，脚本会删除并重建整个 `LOGO-AppIcon/` 与 ZIP，运行前先备份；图标脚本未接入回退。

## 四、目前已知的遗留问题与限制

### 1. 产品与数据

- **没有整张海报草稿持久化**：刷新/关闭/崩溃丢失画布素材、位置、文案、背景和层序；只能及时导出。
- **没有全局撤销/重做、没有工程导入/导出**。
- 自定义背景代码通过 `new Function` 在当前页面上下文运行，可访问页面能力；HTML/CSS 清理有限；代码每次应用同步执行一次并缓存，依赖定时器/动画帧的代码不会逐帧重放；应用瞬间仍占主线程。
- 编辑中仅自定义 LOGO、母本拓印与导出文件夹句柄可本地保存，其他状态刷新即失。

### 2. 母本拓印

- 已有照片不能在菜单间移动，只能导入时选菜单；空位导入固定进第一个菜单。
- v2/v3/v4→5 迁移不可逆、无自动备份；已是 v5 的库不再自动迁移。
- 来源选择器仍为全部顶层照片扁平列表；溯源照片不可继续溯源/放大/单独保存；删除主照片/菜单级联删除。
- 已入库旧照片不自动套用新去底/紧裁规则；「更新照片」或重新导入才处理。
- 读取进度只属于发起框；但程序化 `change` 若没有经过选择器（例如测试直接派发），会默认归属第 1 个空框（真实用户正常路径不会出现）。弹窗导入期间底部主栏不显示进度，但主栏按钮仍禁用。
- 去重只覆盖母本拓印主档案的全部抽屉，溯源照片允许跨记录复用同一照片；历史已存在的重复主照片不自动删除，需通过批量选择删除。旧记录缺少 `contentKey` 时会在后台计算并回写，首次导入会等待；`contentKey` 使用纯 JS 双哈希加长度、命中后再完整字节比较，超大档案首次计算可能耗时。
- 批量删除/拖选目前只在桌面 Chrome 鼠标与 CDP 指针事件下自动化验证；长按阈值约 300ms、拖动只加选不切换、不进入选择模式时普通拖动仍滚动；真实手机长按拖选手感、滚动冲突和横跨多行速度尚未真机验收。批量删除部分失败时仍从当前列表移除并提示「本机下次可能仍出现」；不自动清理历史重复。
- 「从母本拓印选择」的分组栏为只读（只切换，不可改/删/加菜单），选择页本身不支持长按拖选；拖选仅在「所有母本照片」的批量删除模式中提供。

### 3. 图片导入性能（本轮未达原定加速目标）

- **端到端总耗时未显著下降**：桌面合成基准旧版 198/122/168/306ms，最终 Worker 203/132/179/333ms、强制主线程 185/112/176/312ms（顺序：亲本 12MP / 多叶 12MP / 拓印 12MP / 亲本 48MP）。总耗时波动与合成素材/机器有关，不能宣称 -30% 目标达成。
- **Worker 的主要收益是主线程响应性**：解码、分析、PNG 编码在 Worker 中执行；主线程仅做轻量 UI/IndexedDB。Android 模拟器已验证 Worker 路径可导入，但**真机导入耗时、内存峰值、首次 Worker 启动、多张批量导入稳定性与主线程长任务未测**。
- Worker 依赖 `OffscreenCanvas`、Worker 内 `createImageBitmap` 与现代 Chromium/Android WebView；不支持时自动主线程回退（仍可能阻塞）。Worker 通过 Blob URL 内联生成，不新增网络请求，但 `Function.prototype.toString()` 组装源码依赖函数声明保持顶层、未被压缩改名；这是单文件约束下的维护点。
- Worker 的 60 秒超时会终止并回退，极端超大/慢设备可能先等待超时再过回退；批量仍逐张处理，没有并行/队列进度恢复。
- 桌面旧基准 12MP/48MP 数据来自不同轮次，存在机器负载差异；以 `test-artifacts/import-perf-mobile-fixes-*.json` 内 `samples/medianMs/runner` 为准。
- 若用户真机仍觉得慢，下一步应优先采集真机 `window.QinbenImportTimings`（需 debug APK + WebView 远程调试）定位 decode/encode 占比，再评估硬件解码、Worker 内并行或接受质量取舍；本轮没有真机计时。

### 4. 滑动、手势与 Android 兼容

- 新触摸路径已通过桌面 CDP 触摸模拟、Androidbox WebView 实测（控制台滑动从亲本画布切到文案）；**真实 Android 各厂商 ROM、iOS Safari、软键盘弹出、边缘返回手势与触摸取消顺序仍可能不同**，未逐台真机验收。
- 竖向触摸自动化只验证「未 preventDefault + `touch-action: pan-y` + 不切栏」；无头 Chrome 不产生可靠原生滚动量，真正滚动体验仍需真机确认。
- 桌面鼠标/触控笔仍走 pointer 18px 路径；触摸为 12px。输入框、textarea、select、contenteditable、`.bg-selector`、滚动条起点排除；背景横幅滑动优先于切栏。
- 滑动切栏识别到的触摸会阻止后续默认行为并抑制 click；程序化 DOM `.click()` 在滑动后 420ms 内仍可能被拦截（真实点击/自动化 `clickTabByName` 不受影响）。
- 320px 窄屏下顶栏标题与反馈按钮未重叠，但低端机字体渲染差异需真机确认；反馈按钮在手机横屏随 `.topbar` 隐藏。

### 5. 3D、Live 图与 Android 发布

- **真实照片、真实手机、小红书发布链路尚未验收 v0.6.0**：未在真机完成「打开→五栏目/3D→导出 PNG/Live→发布→重进播放」闭环；v0.6.0 的自动检查、强制界面、下载、系统安装与数据保留已在 Androidbox Main（Android 16）验证，官方 v0.6.0 覆盖 v0.5.5 也已验证，但真实「安装未知应用」系统设置页手工操作、厂商 ROM 差异和真机下载/重启场景尚未验收。
- Android v0.5.5 的历史模拟器验证（3 张照片保留、选择模式拖选、拖后立即点击、普通图库长按起拖、返回键）仍有效；原生 MediaStore 写入、相册目录显示、真实 WebView H.264 编码、文件选择器取消路径、真实手机上的长按拖选手感与边缘自动滚动、返回手势、48MP/多张导入内存峰值仍需真机确认。长列表滚动保持与自动滚动由桌面 Chrome 触摸模拟验证。
- 放大预览返回键钩子与静态核对通过，真机物理/手势返回未实测。
- 本地 `leaf3d-app/dist` 仍是 v0.4.0 历史发布包（旧单页），不含当前五栏目/毛玻璃/导入 Worker/拓印管理增强；当前正式交付走 GitHub Release `v0.6.0` 与 Pages，不再以本地 `dist` 作为最新版。
- Live 依赖 WebCodecs H.264/MediaRecorder；旧 WebView 或低端机可能不支持，不支持时明确报错；Android PNG 保存到 `Pictures/亲本画报/`、Live JPG 到 `Pictures/亲本画报3D/`，各移动浏览器下载位置未统一验收。
- 多叶 3D 大量照片无压力数据；3D 参数固定；工具胶囊在窄尺寸可能覆盖海报右下角一小块，已验证可点可见。

### 6. 导出、兼容与测试维护

- 文件夹直存依赖 Chromium File System Access；Firefox/Safari 走下载回退；目录空间不足/权限过期未全测。普通 PNG 固定 1440 × 2560，Live 固定 1080 × 1920/3 秒。
- 日期由系统决定不可手动覆盖；页面不内嵌中文字体。
- 单张图片上限 48MB；普通素材长边约 2400px，多叶/LOGO 约 1600px，拓印主图 1600px、缩略图 360px。多叶无硬上限，无批量队列。
- 去底只处理真实透明通道；完全不透明仅四周均匀近白纯底裁留白；矩形白底、棋盘格画进 RGB 无法识别。
- P0 仍有 8 个已知失败（5 个旧多叶删除按钮断言 + 3 个旧毛玻璃视觉断言），不得写成全绿或放宽断言掩盖。
- 自动化缺口：真实文件选择器取消/多选、拓印 v5 迁移全链路、LOGO 本地恢复、大量多叶、真实手机手势/软键盘/返回键、系统剪贴板/execCommand、Android 原生相册写入/分享、Worker 真机耗时与内存；更新器方面未自动覆盖真实「安装未知应用」设置页、下载失败/取消安装/哈希或签名不匹配的实机负向路径。Android 保存桥接 14/14 是浏览器模拟原生桥接，不是 Android 实机写入。
- 项目现已是公开 Git/GitHub 仓库（`herobee919good-lab/qinben-poster`），有 GitHub Actions 发布流水线；keystore、APK、备份、`.toolchain` 与测试产物仍只保留本地或被忽略，回退可看 Git 历史与 `backups/`。成品是单文件约 1.69 万行 HTML，内嵌长 LOGO base64，不能用会整文件重写/格式化 `embeddedLogoData` 的工具；改前先备份。
- `apksigner verify` 的 v4 校验需设置 `JAVA_HOME` 到 `.toolchain\jdk\jdk-17.0.21.1+2`；构建脚本会自行寻找，独立命令不会。
- `verify_static.py` 默认核对 v0.6.0 草稿；若改默认输出路径需同步更新文档/脚本。
- Worker 源码组装、`OffscreenCanvas.convertToBlob`、ImageBitmap 直接作为 `displayCanvas` 属于本轮新维护点；后续改导入函数时需保持顶层函数声明或同步调整 Worker 组装，并跑 `run-import-pipeline.mjs` 的 Worker/主线程双路径。

### 7. 图标与 Web manifest

- Android 新图标未在真机启动器/单色/圆形遮罩逐台查看；iOS 图标集未拖入 Xcode；ICO/ICNS 只做容器/尺寸验证。
- `site.webmanifest` 占位且 HTML 未引用 manifest；当前不扩展 PWA。
- 图标重新生成依赖硬编码源图路径，脚本会清空整个图标目录与 ZIP，未接测试/CI。

## 五、下一步开发计划

| 优先级 | 方向 | 具体工作 | 验收目标 |
| --- | --- | --- | --- |
| P0 | 真实 Android 验收 | 在真实手机先手动安装一次 v0.6.0，验证启动、五栏目/毛玻璃、长按不选中、横向/略斜向触摸切栏与竖向滚动、背景横幅、拓印单框/弹窗进度、返回键分层关闭、批量拖选/拖后立即点击/去重、图片选择（含取消/多选）、PNG/Live 保存、3D 编码、导入耗时/内存、反馈剪贴板；再用本地测试包或下一版本验证自动强制更新、未知来源授权设置页、下载失败与取消安装路径；最后走小红书发布重播。 | 真机首装和后续强制更新闭环通过；下载网络验证场景有可理解提示；未获新授权不覆盖本地 `dist` v0.4.0。 |
| P0 | 图片导入性能真机定位 | 用 debug APK + WebView 远程调试采集 `QinbenImportTimings` 的 decode/analyze/encode/save 与主线程长任务；针对真机占比优化（硬件解码/Worker 并行/PNG 编码策略），不改变裁切与存储契约。 | 真机总耗时目标重新校准并达成；UI 不长时间冻结；Worker 回退可控。 |
| P0 | 整理 P0 测试基线 | 与用户确认并修正 5 个旧多叶删除断言与 3 个主题视觉断言；把 preview/import/custom-bg/topbar 等新稳定回归纳入清晰基线。 | 根目录 P0 与 3D 套件对当前实现无已知过期断言。 |
| P0 | Android 构建工程化收尾（GitHub 部分已落地） | GitHub Actions 已实现标签发布、签名证书指纹核对、Release/Pages 自动部署；后续可把 `.idsig` v4、build-info 作为 Release 附件，升级已弃用的 action 主版本，并在真机验证后确认正式发布策略。 | 一条命令安全产草稿，`dist` 不被误改，Windows 下可重复；发布附件可追溯。 |
| P1 | 草稿持久化 | 整张海报 IndexedDB 自动保存（图片 Blob、变换、多叶、文案、背景、模式、恢复策略）；处理配额/损坏/旧版本/手动清空。 | 刷新重开恢复上次工程；失败有明确提示且不丢已保存数据。 |
| P1 | 工程导入/导出、撤销/重做 | 带版本工程包；拖动/缩放/旋转/排序/文案/背景/删除历史栈，与草稿恢复兼容。 | 跨设备打开完整工程；连续操作可撤销重做且内存有限。 |
| P1 | Android 图标与更新器实机验收 | 真机验证启动器/单色/圆形遮罩/桌面快捷方式；验收「安装未知应用」权限页、下载中断/重试、取消系统安装后仍强制、签名或哈希异常拒绝；确定是否向更多用户推广 v0.6.0。 | 图标名称正确；强制更新实机闭环通过；旧 v0.5.5/本地 dist v0.4.0 保留回退。 |
| P2 | 自定义背景安全与隔离 | 受限执行环境/Worker/白名单隔离不可信代码，检测外部资源和敏感访问，评估应用阶段进度。 | 不可信代码不接触敏感上下文；合法示例和明暗联动正常。 |
| P2 | 大量多叶与 3D 性能 | 20+ 真实叶片上传、2D/3D 切换与导出压力测试；批量上传队列/进度/缓存清理。 | 可操作、无未捕获错误或持续内存增长。 |
| P2 | 母本拓印增强 | 跨菜单移动、批量移动/删除、来源按菜单筛选、排序搜索、旧库迁移备份。 | 旧 v5 数据不丢照片/溯源；手机宽度可用。 |
| P2 | 跨浏览器与保存兼容 | Edge/Firefox/Safari 验证编辑、长按/滑动、PNG 下载回退、Live 编码、剪贴板回退；真机 Android 相册目录验证。 | 未支持组合有清晰降级，不生成错误格式。 |
| P3 | 移动端与无障碍、维护体验 | 真机触摸/长按/软键盘/焦点/读屏/返回键与导出；首次使用提示、手动日期、可见版本、自动文档哈希/测试统计。 | 主要流程可在目标手机完成；文档与成品一致。 |

**建议启动顺序：** 真机手动安装一次 v0.6.0 并验收（含强制更新、权限和保存流程）→ 采集真实导入阶段数据 → 修正 P0 基线中的 8 个过期断言 → 优化更新器网络等待/重试提示 → 草稿持久化/工程导入导出/撤销重做 → 其余 P2/P3。

## 六、维护约定与文件索引

### 1. 开发约定

- 保持根目录 `亲本画报.html` 单文件、可离线打开；不引入外部运行时依赖、构建步骤或网络请求。
- 不整文件重写、不格式化内嵌 `embeddedLogoData`；修改时只做局部精确变更，先备份或确认已有回退点。
- 保留现有功能，不擅自修改无关文案、按钮、间距和视觉细节。3D 规则受保护：只保留预览内一个开关，亲本和多叶都能用，不恢复 3D 页签、调节面板、说明文字或灯光；普通 PNG 与 Live 图导出不得互相替代。
- 毛玻璃主题层叠硬约束、手机导出栏贴底规则、可选宿主钩子不得破坏；Android 构建必须读取根目录成品，不得回退旧快照。
- 脚本文件（尤其 `build-apk.ps1`）若被工具重写，务必恢复 **UTF-8 BOM** 再用 Windows PowerShell 5.1 运行。
- 修改前先提交方案，用户批准后再操作；没有明确要求不运行全量 P0 回归，但本轮方案已明确包含一次根目录 P0；必须完成相关语法检查、真实浏览器定向验证、错误与外部请求检查。
- 完成后同步更新 NOTES、交接说明、相关测试/Android 文档中的文件大小、行数、哈希、测试结果、日志和样片路径；临时脚本、浏览器配置和进程应清理。
- Android v0.6.0 已通过 GitHub Release + Pages 发布；后续版本必须递增 `versionCode`、保持同一签名证书并推送 `vX.Y.Z` 标签。本地 `dist` 仍保留 v0.4.0 历史包，不覆盖为草稿；不扩展为 PWA。

**已固定、不得回退的界面与行为约束（本轮更新）：**

- 亲本画布属性面板 `#inspector` 及其标题 `#insTitle`、大小/旋转滑条、`#resetLayerBtn` 均保持删除；画布缩放/旋转/滚轮与放大预览中的照片/标注「恢复默认」保留。
- 顶部品牌区只保留「植物亲本画报」一行，不恢复英文副标题或第二行占位。
- 顶栏右上角保留 `#feedbackSponsorBtn`「反馈·赞助」：点击复制 `jiawei95m` 并提示「已复制微信账号」，不改成弹窗/外链/二维码。
- 桌面端顶栏保留 `#checkUpdateBtn`「检查更新」：仅点击时加载 Pages `latest.js`，展示新版本纯文本说明与 GitHub Release HTML 下载；Android 页面隐藏该入口，不提供手动检查桥接。页面加载不得自动联网。
- Android 自动更新必须保持：启动/回前台读取 Pages 清单；更高 versionCode 强制更新、无跳过；下载后校验大小/SHA-256/包名/versionCode/签名证书；系统安装器确认；取消/失败不得放行旧版；`INTERNET` 与 `REQUEST_INSTALL_PACKAGES` 之外的额外权限需重新评估。
- 普通 UI 文字保持不可选中；输入框/textarea/select/contenteditable 保持可选可编辑。
- 五栏目滑动：触摸采用独立 touch 路径、约 12px 横纵方向锁定、横向锁定后阻止默认行为；鼠标/触控笔 pointer 18px；控制台按钮/卡片/空白处可起手，立即切换、同手势一次、首尾循环；输入框内部与 `.bg-selector` 除外；边界 `.console` 保持 `touch-action: pan-y; overscroll-behavior-x: none`，不得在竖向手势中 `preventDefault`。
- 四格背景横幅按住左右滑动，标签连续跟随并同步预览、松手吸附；拖动后的 click 不得覆盖最终风格。
- **母本拓印主栏读取进度只属于发起导入的单个空框**（本轮由“三个框同时显示”改为单框归属）：仅 `busyOrigin.kind==='quick'` 且 `slotIndex` 匹配的框显示「正在读取照片… / 读取 i / N…」并 `aria-busy=true`；其余空框仅禁用、保持加号、标签隐藏且 `aria-busy=false`；弹窗导入只在弹窗导入格显示进度。读取期间按钮禁用但 label 对比较高可读（仅图标淡），空闲无新增常驻文字。完成后恢复加号/照片。
- 返回键必须先消费打开的弹层：二级菜单删除确认框 → 批量删除确认框 → 图片来源/选择弹层 → 「所有母本照片」弹窗（选择模式先退出选择、详情先回图库）→ 放大预览；忙碌时只消费不关闭。不得退回“弹层打开时直接退出应用/弹退出确认”。
- 「从母本拓印选择」必须复用图库三列网格、分组栏、照片卡片/名称蒙层/选中勾；选择页分组栏只读（只切换，不提供改/删/加），分组切换保留已选；亲本单槽单选、多叶画布多选，确认流程不变。
- 「所有母本照片」提供「批量选择」；选择模式下点击切换、长按约 300ms 后拖动只加选、普通拖动仍滚动；提供全选本组/取消全选/删除已选；批量删除前必须二次确认，删除主照片连同溯源照片并逐张写入 IndexedDB；部分失败必须明确提示「本机下次可能仍出现」，不得误报成功。
- 母本拓印主档案（所有分组）必须按内容去重：新增导入和「更新照片」都检查；重复不计入新增、不写 IndexedDB，并提示跳过/已在档案中；旧记录需计算 `contentKey`；溯源照片允许复用同一照片内容，历史重复不自动删除。
- 「风格自定义提示词」保留 1,682 字、28 行版本：「我的风格需求：」在最前，其后含性能与兼容约束；复制按钮、备用框与复制失败路径保持可用。
- 所有照片导入必须经过 `prepareImportedPhotoCanvas()` 的同一套去底/紧裁算法；Canvas 自定义背景应用时缓存 proof 位图，预览/拖拽/导出/3D 不再重跑用户代码；导入优先走内联 Worker、失败自动主线程回退；拓印仍保存 PNG，不降低长边、不改变裁切/去底输出。

### 2. 关键文件索引

| 路径 | 用途 |
| --- | --- |
| [亲本画报.html](亲本画报.html) | 唯一网页成品，包含 HTML/CSS/JS、默认 LOGO、毛玻璃主题、3D/Live、手势、图片导入 Worker、拓印单框进度、桌面「检查更新」、可选宿主保存钩子；当前 v0.6.0。 |
| [交接说明.md](交接说明.md) | 详细逐轮变更、每轮需求、历史实现、当前视觉主题、Android 来源纠正和后续注意事项；本轮新增第 66 条与 v0.6.0 自动更新状态。 |
| [UINOTES.md](UINOTES.md)、[NOTES-历史记录.md](NOTES-历史记录.md) | UI/进度概览与旧 NOTES 快照，仅供追溯；当前以本 NOTES、交接说明和源码为准。 |
| [RELEASING.md](RELEASING.md) | GitHub Releases + Pages 发布步骤、Secrets 名称、版本递增、签名指纹、回退与更新器安全边界。 |
| [backups/update-20261231/](backups/update-20261231/) | v0.6.0 实现前备份（根 HTML、MainActivity、adapter、构建/静态脚本、AndroidManifest、strings、文档等）；仅本地保留，不提交。 |
| [backups/NOTES-20261231-imprint-drag.md](backups/NOTES-20261231-imprint-drag.md)、[backups/亲本画报-20261231-imprint-drag.html](backups/亲本画报-20261231-imprint-drag.html) | v0.5.5 轮次前的历史备份；更早轮次见 `backups/`。当前回退优先使用 Git 历史与 `v0.6.0` 标签。 |
| [leaf3d-app/web/android-adapter.js](leaf3d-app/web/android-adapter.js) | 当前 Android 保存适配器（分块保存、失败中止、宿主钩子、返回键内容保护、Android 宿主标记），2,884 字节，SHA-256 `9fa68043…0e67c5`。 |
| [leaf3d-app/web/build_web.py](leaf3d-app/web/build_web.py) | 打包器：读根成品，仅注入一次适配器，输出 `web/leaf3d.html` 与 Android 资源。 |
| `leaf3d-app/web/leaf3d.html`、`leaf3d-app/android/assets/www/index.html` | 当前打包网页（857,746 字节、16,973 行，字节相同，来源根成品；构建生成、被 `.gitignore` 忽略）。 |
| [leaf3d-app/android/java/com/jiawei/qinben3d/MainActivity.java](leaf3d-app/android/java/com/jiawei/qinben3d/MainActivity.java) | Android WebView 宿主、选图、PNG/JPG 分块保存桥接、返回键保护、`UpdateManager` 生命周期接入。 |
| [UpdateManager.java](leaf3d-app/android/java/com/jiawei/qinben3d/UpdateManager.java)、[UpdateFileProvider.java](leaf3d-app/android/java/com/jiawei/qinben3d/UpdateFileProvider.java) | Android 强制更新器（清单、下载、校验、强制界面、安装权限）与受限更新 APK Provider。 |
| [leaf3d-app/build-apk.ps1](leaf3d-app/build-apk.ps1)、[leaf3d-app/tests/verify_static.py](leaf3d-app/tests/verify_static.py) | 构建脚本（默认 v0.6.0/code11，UTF-8 BOM，读取 `update-config.json`、校验页面版本 meta、清理中间 APK）；v0.6.0 静态核对脚本。 |
| [leaf3d-app/update-config.json](leaf3d-app/update-config.json) | Release 仓库 `herobee919good-lab/qinben-poster`、Pages 地址、`latest.json` URL、公开签名证书指纹。 |
| [leaf3d-app/tests/run-android-package.mjs](leaf3d-app/tests/run-android-package.mjs) | Android 打包页面/保存桥接/返回钩子/隐藏手动更新入口 14 项浏览器测试。 |
| [leaf3d-app/tools/build_update_manifest.py](leaf3d-app/tools/build_update_manifest.py)、[leaf3d-app/tests/test_update_manifest.py](leaf3d-app/tests/test_update_manifest.py) | Pages `latest.json` / `latest.js` 生成脚本与 3 项清单单测。 |
| `.github/workflows/release.yml` | `v*` 标签触发的正式发布流水线：校验、测试、签名构建、证书指纹核对、Release、Pages。 |
| [植物亲本画报-v0.6.0.apk](植物亲本画报-v0.6.0.apk)、[GitHub Release v0.6.0](https://github.com/herobee919good-lab/qinben-poster/releases/tag/v0.6.0) | **当前官方发布包**：v0.6.0 / code11，485,168 字节，SHA-256 `7ae75b87…2d90f7`；根目录副本与 Release APK 一致。 |
| [leaf3d-app/draft-apk-v0.6.0-from-root/](leaf3d-app/draft-apk-v0.6.0-from-root/) | 本地同源构建草稿：APK SHA-256 `47811969…8bf44`、`build-info.json` 1,013 字节；仅本地验证，未发布。 |
| [植物亲本画报-v0.5.5.apk](植物亲本画报-v0.5.5.apk)、[leaf3d-app/draft-apk-v0.5.5-from-root/](leaf3d-app/draft-apk-v0.5.5-from-root/) | 上一版 v0.5.5 / code10 历史安装包与草稿；无更新器，仅作回退/对照，不要误装为当前版。 |
| [leaf3d-app/backups/apk-history/](leaf3d-app/backups/apk-history/) | 已归档的 v0.5.0–v0.5.4 旧草稿 APK/idsig/build-info，保留回退，不要安装。 |
| [leaf3d-app/dist/](leaf3d-app/dist/) | 本地历史 v0.4.0 发布包（旧单页），不含当前根目录成品；不再是最新发布渠道。 |
| `leaf3d-app/backups/invalid-draft-v0.5.0-old-3d-ui/` | 历史错误旧草稿，仅追溯，不要安装。 |
| `leaf3d-app/web/source/original.html`、`web/photo3d.js`、`web/photo3d.css` | 旧单页历史文件，不参与 APK 构建与验证。 |
| [tests/README.md](tests/README.md)、[tests/run-regression.mjs](tests/run-regression.mjs)、[tests/run-3d-merge.mjs](tests/run-3d-merge.mjs)、[tests/run-preview-tweaks.mjs](tests/run-preview-tweaks.mjs) | P0 测试说明与套件、3D 合并套件、预览/手势/拓印提示定向套件（46 项）；共用 `tests/cdp.mjs`、`tests/fixtures.mjs`。 |
| [tests/run-imprint-management.mjs](tests/run-imprint-management.mjs) | 母本拓印管理定向套件（33 项）：返回键、图库式选择页、批量选择/拖选/删除、触摸区间加选与拖后立即点击、滚动保持/边缘自动滚动、去重、构建版本 meta。 |
| [tests/run-import-pipeline.mjs](tests/run-import-pipeline.mjs)、[tests/bench-import.mjs](tests/bench-import.mjs) | 图片导入定向回归（20 项，Worker/主线程双路径、裁切、EXIF、计时、拓印保存）与桌面端到端性能基准（只测量，不接固定回归）。 |
| [tests/run-custom-bg.mjs](tests/run-custom-bg.mjs) | 自定义背景缓存/提示词定向回归（36 项）。 |
| [tests/run-topbar-feedback.mjs](tests/run-topbar-feedback.mjs) | 顶栏反馈按钮定向回归（17 项）。 |
| [tests/run-update-check.mjs](tests/run-update-check.mjs) | 桌面检查更新定向回归（13 项）。 |
| `LOGO-AppIcon/`、`LOGO-AppIcon.zip` | 图标套件与压缩包；用法见 `LOGO-AppIcon/README.md`。 |
| `皮肤版本/`、`UI样张/` | 主题来源/材质表/早期 UI 变体，旧变体不是运行依赖。 |
| `test-artifacts/`、`test-artifacts/验收截图/` | 回归日志、Live 图样片、更新检查/强制界面截图与 UI XML、图标脚本与验收截图；本地产物不提交。 |

### 3. 当前备份与草稿关系

- v0.6.0 实现前备份在 `backups/update-20261231/`（根 HTML 为 v0.5.5 阶段版本，另含修改前 MainActivity、adapter、Manifest、strings、构建/静态脚本与文档）；该目录仅本地保留。v0.6.0 正式回退优先使用 Git 标签 `v0.6.0`（源码提交 `e01a589`，清单/构建/测试修复后）与 GitHub Release 产物；其后文档修正提交 `eed18b1` 不改变二进制产物。
- 更早网页回退：`backups/亲本画报-20261231-imprint-drag.html`（v0.5.4 阶段，835,638 字节）；v0.5.5 相关备份为 `backups/*-20261231-imprint-drag.*`，v0.5.4 备份为 `backups/*-20261231-apk-identity.*`。
- 更早网页回退见 `backups/`：`亲本画报-反馈赞助与提示词顺序前.html`、`亲本画报-提示词性能约束前.html`、`亲本画报-自定义背景缓存前.html`、`亲本画报-图片导入性能优化前.html`、`亲本画报-母本拓印导入提示前.html`、`亲本画报-手势交互改动前.html`、`亲本画报-移除属性面板与英文副标题前.html` 等。
- Android 当前官方发布：GitHub Release `v0.6.0`（`qinben-3d-v0.6.0-release.apk`，485,168 字节，SHA-256 `7ae75b87…2d90f7`）；根目录 `植物亲本画报-v0.6.0.apk` 为相同文件哈希的安装副本；本地同源草稿 `draft-apk-v0.6.0-from-root/`（APK 哈希 `47811969…8bf44`，仅构建时间戳不同）与 `build-info.json` 仅用于本地验证。v0.5.5 及更早旧草稿保留回退；`dist` 仍 v0.4.0。
- 旧草稿归档：`leaf3d-app/backups/apk-history/` 中的 `draft-apk-v0.5.0/`、`draft-apk-v0.5.0-from-root/`、`draft-apk-v0.5.1-from-root/`、`draft-apk-v0.5.2-from-root/`、`draft-apk-v0.5.3-from-root/`、`draft-apk-v0.5.4-from-root/` 与 `植物亲本画报-v0.5.4.apk`；构建脚本/静态脚本旧副本在 `leaf3d-app/backups/`。
- 本轮新增性能基准文件：`test-artifacts/import-perf-mobile-fixes-old.json`、`import-perf-mobile-fixes-final3-worker.json`、`import-perf-mobile-fixes-final2-main.json` 及对应 `.log`。
- 当前无额外临时服务器/浏览器/模拟器进程；Androidbox Main 已恢复 off。更新验证证据：`test-artifacts/update-force-dialog.png`、`test-artifacts/update-force-dialog-ui.xml`、`test-artifacts/live-desktop-update-check.json`、`test-artifacts/update-*.log`，以及 Release 下载副本 `test-artifacts/release-v0.6.0/`（均被 `.gitignore` 忽略）。
