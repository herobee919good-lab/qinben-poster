# 《植物亲本画报》项目进度 NOTES（Android 3D 测试工程）

> 更新日期：2026-12-31  
> 当前版本：**v0.6.0 / versionCode 11**，公开 GitHub Release `herobee919good-lab/qinben-poster`，Pages `https://herobee919good-lab.github.io/qinben-poster/`；根目录安装副本 `植物亲本画报-v0.6.0.apk`，草稿 `draft-apk-v0.6.0-from-root/`。本地 `dist/` 仍是历史 v0.4.0；v0.5.5 及更早版本需手动安装一次 v0.6.0 才能接入自动更新。  
>
> **2026-12-31 v0.6.0 自动强制更新（覆盖下文旧哈希/旧发布状态）：** 新增 `UpdateManager`、`UpdateFileProvider` 与 `MainActivity` 生命周期接入；Manifest 仅加 `INTERNET` 和 `REQUEST_INSTALL_PACKAGES`。启动/前台读取 Pages `latest.json`，高于已安装 versionCode 即显示不可取消的强制更新界面；无手动检查、无稍后。下载走系统 `DownloadManager` 到应用专用目录；安装前核对大小、SHA-256、包名、versionCode 与签名证书（与已安装一致），失败删除并拒绝安装；取消安装、无权限、下载失败仍停在强制入口，强制状态持久化；回前台有未导出画布内容时推迟到下次冷启动。另加桌面端顶栏「检查更新」：仅在点击时加载 Pages `latest.js`，新版本弹层展示纯文本说明并下载 Release HTML；Android 页面隐藏该入口且无手动检查桥接。根 HTML 854,817 字节/16,894 行/SHA-256 `69b032fc91d6d8b895d1cdb902c9fc8546f1988a50113f6fa9c48fc381e68340`；打包 HTML 857,746 字节/16,973 行/SHA-256 `248115abcf49d60c1d0bf2c75d7c87b8a0a1b7a991508375f46cacf8c4b525b6`；GitHub Release/根目录 APK 485,168 字节/SHA-256 `7ae75b87f579052b990d79d3ed66072ed3815ca5d8fca2d7f5eeefcba72d90f7`（本地同源草稿 `47811969…8bf44`，仅构建时间戳不同；签名证书 `c28abf60…8d8b3` 未变）；`build-info.json` 1,013 字节。验证：清单单测 3/3、桌面更新 13/13、顶栏 17/17、Android 打包 14/14、静态校验通过、预览 46/46、导入 20/20、3D 51/51；P0 仍 179/187（8 个既有过期断言）。GitHub Actions 发布流水线与 Secrets/回退说明见根 `RELEASING.md`。Androidbox Main（Android 16）已用正式 Pages 清单与本地同签名 versionCode 10 调试测试包完成强制更新：界面不可取消、返回键无法关闭、DownloadManager 下载 485,168 字节正式 APK、校验通过后系统安装器覆盖安装为官方 versionCode 11（非 debuggable），更新前预置的 2 条母本拓印记录保留；官方 v0.6.0 覆盖 v0.5.5 启动日志为 `Loaded HTML build=0.6.0|11 installed=0.6.0|11`。模拟器默认 PARTIAL_CONNECTIVITY 时下载会等待网络验证，关闭测试模拟器的 captive portal 探测并重连后完成；真机、安装未知应用系统设置页与厂商 ROM 尚未验收。  
>
> **2026-12-31 v0.5.5 批量拖选修复（覆盖下文旧哈希/旧草稿状态）：** 用户反馈「所有母本照片」批量删除时拖选逻辑不对。复现根因：旧 `imprintSuppressClickUntil` 时间窗拦截拖选/长按后 500–800ms 内下一次真实点击；`elementFromPoint` 逐点加选导致快速/斜向拖动漏中间卡；普通图库长按进入选择模式立即 `renderImprintViewer()` 清空重建 → 滚动位置归零、导入格消失使三列网格重排、Android 触摸指针因按钮被移除而丢失；无边缘自动滚动与卡片 `contextmenu`/`dragstart` 防护。修复：① 改一次性 `imprintSuppressClick`，只拦截已激活手势结束后紧随的 `isTrusted` click，任何新 `pointerdown` 立即清除；② 以 `anchorId` 到当前命中卡在 DOM 顺序中的闭区间连续加选（只加不取消，快速/斜向/反向不漏卡）；③ 长按激活时 `#imprintViewerBody.setPointerCapture(pointerId)`；普通图库长按起拖设置 `needsSelectionRender`，拖动期间不重排，原地 `.is-drag-selected` 高亮已选卡，松手再 `renderImprintViewer({preserveScroll:true})`；④ 拖到滚动区上下边缘 48px 内 rAF 自动滚动 3–14px/帧并继续加选，松手/取消/关闭/失焦/页面隐藏立即停止；⑤ `renderImprintViewer(options)` 支持 `preserveScroll`，选择模式切换保持滚动；⑥ 网格 `touch-action:pan-y`、卡片/图片 `-webkit-user-drag:none`，选择/拖选时拦截卡片 `contextmenu`/`dragstart`；未满 300ms 快速拖动仍走滚动且不阻止默认；多指不启动拖选。未改 `MainActivity`、IndexedDB v5、删除/去重与返回键。产物：根成品 842,528 字节、16,621 行、SHA-256 `c7e825bbd6530585f8eaf65de42edc39b1639eb171714d9113ee4087102f5f5f`；打包网页 845,396 字节、16,699 行、SHA-256 `2b96142b91393ea1f633b34619cba000f3758cf2a6815c69e747f4bdd92c9d00`；APK 468,785 字节、SHA-256 `652ebf69c8c40b0e399ee14574ce13e2889aac44ea63317e1a45fc229c1cedec`（v0.5.5/code10），idsig 6,656 字节、SHA-256 `b90a2a6d179adaf843ff769aceaf13569e3b3fdb15b6b67cbfc79a1a22a2b7ea`；`build-info.json` 851 字节。验证：`run-imprint-management.mjs` **33/33**（新增触摸区间补选/拖后立即点击/普通图库长按起拖/滚动保持/边缘自动滚动等 10 项）、`run-preview-tweaks` 46/46、`run-import-pipeline` 20/20、`run-3d-merge` 51/51、`run-android-package` 13/13、`verify_static.py` 全部通过、P0 179/187（8 个既有过期断言）；v3+v4 签名通过。Androidbox Main（Android 16）在已有 3 张照片的 v0.5.4 上覆盖安装：logcat `Loaded HTML build=0.5.5|10 installed=0.5.5|10`，`versionName=0.5.5 / versionCode=10`；OCR 确认选择模式内长按 0.5s 后直接拖到第 3 张「已选 3 张」、松手立即点第 3 张「已选 2 张」、普通图库长按不松手直接拖到第 3 张进入选择并「已选 3 张」、返回键退出选择再关闭图库且应用仍在前台；验收后模拟器 off。模拟器仅 3 张照片，长列表滚动保持/自动滚动/批量删除由桌面 Chrome 触摸套件验证。v0.5.4 草稿与根目录副本归档到 `backups/apk-history/`，活跃草稿仅 v0.5.5；`dist` 仍 v0.4.0，未发布、未真机验收。证据：`test-artifacts/imprint-drag-*.log`、`leaf3d-app/test-artifacts/imprint-drag-android-package.log`、`apk-v0.5.5-emulator-*.png`、`apk-v0.5.5-emulator-verification.txt`；备份 `backups/*-20261231-imprint-drag.*`。  
>
> **2026-12-31 v0.5.4 APK 身份/缓存修复（覆盖下文旧哈希/旧草稿状态）：** 用户反馈安装后仍为旧界面/缺本次功能。核查 v0.5.3 草稿内部一致（根成品/打包网页/APK 内网页哈希一致、Manifest v0.5.3/code8、签名有效），问题指向装错旧草稿或 WebView 缓存。修复：`MainActivity` 使用 `LOAD_NO_CACHE`、启动前 `clearCache(true)`、`shouldInterceptRequest` 直接返回当前 APK 的 `assets/www/index.html` 流，不清用户 IndexedDB/localStorage；`onPageFinished` 读取页面 meta 记录 `Loaded HTML build=... installed=...`，不一致时 logcat/Toast 告警。根 HTML 新增 `qinben-app-version=0.5.4`、`qinben-app-version-code=9`；`build-apk.ps1` 默认 v0.5.4/code9/`draft-apk-v0.5.4-from-root`，校验 meta 与参数一致，成功签名后清理 `build/base-*.apk`；`verify_static.py` 默认核对 v0.5.4 并校验 meta/APK 版本/功能标识。v0.5.0–v0.5.3 草稿归档 `backups/apk-history/`，活跃目录只留 v0.5.4，根目录副本 `植物亲本画报-v0.5.4.apk` 与草稿同哈希。产物：根成品 835,638 字节、16,468 行、SHA-256 `d08eb49159b163087746dcfc89a07542972629beff8e8b0ff8bbcd2c285f6e4c`；打包网页 838,506 字节、16,546 行、SHA-256 `6ae567e25597a857b871b9f76e5028f2b2852b2c9c0facb49abb21649ff2eb52`；APK 468,784 字节、SHA-256 `454413db3a31cad9362e9db508e621ac765f0ae2a20088220123418950d21560`，idsig 6,656 字节、SHA-256 `cfa9d49b00185e6d05a276852b890d16b74c2d432db47f901d3113e67e46145f`。验证：Androidbox Main 先启动旧 v0.5.3 再覆盖 v0.5.4，logcat `Loaded HTML build=0.5.4|9 installed=0.5.4|9`，`dumpsys package` versionName 0.5.4/versionCode 9，返回键关闭图库弹窗后焦点仍 MainActivity；`run-imprint-management` 23/23、preview 46/46、import 20/20、3D 51/51、android package 13/13、`verify_static.py` 全部通过、P0 179/187（8 个既有过期断言）；v3+v4 签名通过；`dist` 仍 v0.4.0 未覆盖，未发布、未真机验收。旧 v0.5.2/v0.5.3 等记录保留为历史。  
>
> **2026-12-31 v0.5.3 母本拓印管理（覆盖下文旧哈希/旧草稿状态）：** 根成品 835,535 字节、16,466 行、SHA-256 `04f70f398b706bae625fdc0ec6741f64f28a9c6056e7a24559537055d8246ebc`；打包网页 838,403 字节、16,544 行、SHA-256 `f9c53a9f284e3223f2a07747a5aa2306d7007dbfae66b0f8e4f487f39a6e40c7`；新 APK `draft-apk-v0.5.3-from-root/qinben-3d-v0.5.3-release.apk` **468,784 字节、v0.5.3 / versionCode 8、SHA-256 `e394d4a4fcfedf13d714cce292e83fa155a51b08d1e69ab21dccd2aa2e9acabd`**，匹配 v4 `.idsig` 6,656 字节、SHA-256 `bf4d13c860cfbf4e1b1c412239d98d6aaab94882b081dd1741ff48dfbab964d8`；`build-info.json` 850 字节。修改：① `QinbenHandleBack` 按层级关闭菜单删除确认、批量删除确认、图片来源/选择弹层、母本拓印图库（选择模式先退出、详情先回图库）和放大预览；②「从母本拓印选择」复用图库三列网格/分组栏/照片卡片，选择页分组只读、跨组保留已选；③「所有母本照片」新增批量选择、点击/长按约 300ms 拖选、全选本组、二次确认批量删除，主照片与溯源一起删除，部分本机删除失败明确提示；④ 母本拓印主档案按内容去重（`contentKey` 双哈希+长度，命中后完整字节比较），连续/同批/跨分组/更新均检查，旧记录后台补指纹，溯源允许复用同图，历史重复不自动删除。验证：`run-imprint-management` 22/22、`run-preview-tweaks` 46/46、`run-import-pipeline` 20/20、`run-3d-merge` 51/51、`run-android-package` 13/13、`verify_static.py` 全部通过、P0 179/187（8 个既有过期断言）；v3+v4 签名通过；`dist` 仍为 v0.4.0。Androidbox Main（Android 16）实测最终 APK 覆盖安装启动、打开图库按系统返回键只关闭弹窗且 `mCurrentFocus` 仍为 `MainActivity`、批量选择模式界面可进入；验收后模拟器恢复 off；未发布、未真机验收。`build-apk.ps1`/`verify_static.py` 默认版本/目录改为 v0.5.3/code8/`draft-apk-v0.5.3-from-root`，脚本保持 UTF-8 BOM。旧 v0.5.2/v0.5.1 草稿保留回退；根目录 NOTES/交接说明已同步。  
>
> **2026-12-31 v0.5.2 移动端三项修复（覆盖下文旧哈希/旧草稿状态）：** 根成品 804,694 字节、15,794 行、SHA-256 `7e7ef832fe43060a440625f1132c544c4f6eff70881f7ba367d8a5ccedeea31b`；打包网页 807,562 字节、15,872 行、SHA-256 `13c35c418065cc45d1d447d111a14e7ebfae36685cce46b96be164de1c2e411f`；新 APK `draft-apk-v0.5.2-from-root/qinben-3d-v0.5.2-release.apk` **460,592 字节、v0.5.2 / versionCode 7、SHA-256 `a023e99d17602cefcd866c7540083a1d06455205031ed380fc2c88e7cdfcdaf0`**，匹配 v4 `.idsig` 6,656 字节、SHA-256 `f943169c6bf91c674d2d27ec7367ea7ef002721ae074a411545d63d5c87e5251`；`build-info.json` 850 字节。修改：① 触摸切栏改独立 touch 路径（12px 方向锁定、横向锁定后 preventDefault、竖向不阻止；鼠标仍 18px pointer）；② 母本拓印进度只归属发起空框/弹窗导入格（`busyOrigin` + `data-slot-index`），其余空框保持加号且禁用；③ 图片导入优先内联 Worker（文件头优先读尺寸、OffscreenCanvas 分析、拓印 PNG 在 Worker 编码、ImageBitmap 直传、失败/不支持自动主线程回退；`QinbenImportTimings` 新增 `runner`）。桌面端到端总耗时与旧版接近，主要收益是主线程响应性，30% 加速目标未达成，真机耗时未测。验证：`run-preview-tweaks` 46/46、`run-import-pipeline` 20/20、`run-3d-merge` 51/51、`run-android-package` 13/13、`verify_static.py` 全部通过、P0 179/187（8 个既有过期断言）；v3+v4 签名通过；`dist` 仍为 v0.4.0。Androidbox Main（Android 16）实际安装启动 v0.5.2，OCR 核对五栏目，实测控制台滑动切到文案、系统照片选择器导入一张母本照片成功且无 Worker 回退告警；验收后模拟器恢复 off；未发布、未真机验收。`build-apk.ps1`/`verify_static.py` 默认版本/目录已改为 v0.5.2/code7/`draft-apk-v0.5.2-from-root`，脚本保持 UTF-8 BOM（工具重写后需恢复）。旧 v0.5.1 草稿保留回退；根目录 NOTES/交接说明已同步。  
> **2026-12-31 v0.5.1 重建（覆盖下文旧哈希）：** 按用户指定，唯一目标为绝对路径 `D:\ai项目 花柱画报\亲本画报.html`。未改根目录 HTML、Android Java 或适配器；改造 `build-apk.ps1` 支持 `-VersionName/-VersionCode/-OutputDir`，默认写新草稿目录并校验源绝对路径及构建前后哈希，修复 PowerShell 5.1 下 `javac` stderr 与中文 BOM 问题，`build-info.json` 新增 `sourceHtmlPath`。根成品 784,052 字节、15,329 行、SHA-256 `86dc380b124b5e564bf41edb1f0e03aa2b5aca4282e5f4da609ec670ac86a419`；打包网页 786,920 字节、15,407 行、SHA-256 `85726b676bd03f973a74d8e2c8135889e6732cea7631abb9cbc27936353fdee7`；新 APK `qinben-3d-v0.5.1-release.apk` **456,497 字节、v0.5.1 / versionCode 6、SHA-256 `44255bc49de0e648e754da037df93384c7648ade66b8353e781de766a822ca17`**；匹配 v4 `.idsig` 6,656 字节、SHA-256 `d49b442a17a707b1a253d5cfd7d37d914a74dc939106d8c202ea064e71db93ff`；`build-info.json` 850 字节。v3+v4 签名校验通过，证书仍为 `c28abf60…`。`verify_static.py` 全部通过、`run-android-package.mjs` 13/13、`dist` 22 个文件哈希未变仍为 v0.4.0。Androidbox Main（Android 16）已实际安装启动，包信息确认 `versionCode=6 / versionName=0.5.1`；Windows OCR 核对标题、反馈按钮与五栏目「亲本画布 / 文案 / 背景 / 多叶画布 / 母本拓印」，不是旧单页；验收后模拟器恢复 off。旧草稿/脚本备份在 `backups/`，未发布、未在真机验收。  
> **此前 2026-12-31 APK 刷新（v0.5.0，被上段覆盖）：** 按用户要求从当前根目录成品重新生成网页、编译、打包并签名草稿，未改 HTML、Android 原生源码、适配器或版本号。根目录成品 784,052 字节、15,329 行、SHA-256 `86dc380b124b5e564bf41edb1f0e03aa2b5aca4282e5f4da609ec670ac86a419`；打包网页 `web/leaf3d.html` 与 `android/assets/www/index.html` 786,920 字节、15,407 行、SHA-256 `85726b676bd03f973a74d8e2c8135889e6732cea7631abb9cbc27936353fdee7`；草稿 APK 456,496 字节、SHA-256 `286448da032e023a337c99e867f3c4779808e502b2671728c5e5605cc53dedc4`；匹配的 v4 `.idsig` 6,656 字节、SHA-256 `655d0ef075835b598a646824a190747b7aaf5a14746e862925b5f4b169e5b691`；`build-info.json` 778 字节，root/adapter/HTML/APK 哈希均一致。APK 的 v3 签名与 idsig 的 v4 签名均通过，证书仍为 `c28abf60…`。验证：`run-android-package.mjs` 13/13、`verify_static.py` 全部通过，`dist` 22 个文件前后哈希未变、仍为 v0.4.0；按约定未跑全量 P0 和其他浏览器套件。旧草稿归档 `backups/draft-apk-v0.5.0-before-apk-refresh/`，临时构建脚本已清理；Androidbox `Main` 关闭，未安装/未发布。  
> **此前 2026-12-31 状态（被上段覆盖）：** 根目录成品 757,817 字节、14,809 行、SHA-256 `81e184d040d083a1e087c63e986183fe50dbc151ba6dca1de0a6496142a71d4e`（属性面板整块与标题、英文副标题已删除；UI 文字长按不选中、输入框仍可选；五栏目控件/卡片/空白处滑动立即切栏并循环；背景四格横幅滑动选风格、标签跟随且不可选；母本拓印三个导入框读取时显示「正在读取照片…」/「读取 1 / N…」并同步进度）；打包网页 `web/leaf3d.html` 与 `android/assets/www/index.html` 760,685 字节、SHA-256 `d820d16b279ade99569d27d8555078ca1522cbf12e2c4dd73e0977e416abcce1`；`MainActivity.onBackPressed()` 仍先调用根目录 `window.QinbenHandleBack()` 退出放大预览。重建的草稿 APK `draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk` 452,400 字节、SHA-256 `eb827a5aa6db9bb77301141cc5dc3d443b780aa98d7b4dbff295fd6fb2496ab3`；`dist` 22 个文件哈希未变，仍为 v0.4.0。本轮浏览器测试：`run-preview-tweaks.mjs` 44/44、`run-3d-merge.mjs` 51/51、`run-android-package.mjs` 13/13、`verify_static.py` 全部通过；按约定未运行全量 P0。验收截图在根目录 `test-artifacts/验收截图/`（含 `index.html`、`README.md` 与 11 张需求对比/说明图），已更新第 1/8/9/10/11 项说明。真机返回键/手势仍未实测。  
> 工程目录：`D:\ai项目 花柱画报\leaf3d-app`  
> 历史单页状态（当前 APK 已改为根目录五栏目成品，见下段）：导出是 Motion Photo 单 JPG（Live 图）；当前 HTML 的 3D 短片已整合为预览图内唯一的「开启 3D / 退出 3D」按钮。页签条、3D 页签、3D 面板、强度/厚度滑杆、自动轻摆复选框、状态栏和说明文字全部移除；立体强度 200%、叶片厚度 70、经典轻摆改为固定常量，灯光功能保持全部删除。叶面直接输出未受光处理的原图，只保留厚度侧壁、投影、分层视差。**已发布 v0.4.0 APK 尚未包含这些最新 HTML 改动；2026-12-30 又把工程更新为 v0.5.0 品牌草稿（应用名「植物亲本画报」、项目 LOGO 图标、新 favicon）并构建过一次本地 release 草稿，但按用户要求暂缓发布；所有新版 App 导出文件仍待真机小红书补验**。  
> **2026-12-30 未发布品牌草稿状态：** `android/res`、`strings.xml`、`MainActivity.java`、`web/build_web.py`、`photo3d.css`、`build-apk.ps1`（0.5.0 / versionCode 5）与 `tests/verify_static.py` 已更新；`web/leaf3d.html` 与 `android/assets/www/index.html` 已按新品牌重新生成（694,093 字节，SHA-256 `60dc8a7ea960070bdcbd2ad70f941232c3423120ba532061f1c8f3171d215839`）。草稿 APK `qinben-3d-v0.5.0-release.apk`（436,016 字节，SHA-256 `6cc64ddb9e818aca989ebb5c821b852f0fb61f28d64e85a28b851b66d1b438d7`）、`.idsig` 和 v0.5.0 `build-info.json` 都在 `draft-apk-v0.5.0/`。`dist/` 只保留 v0.4.0 发布/调试 APK，`dist/build-info.json` 已恢复为 v0.4.0 元数据；未构建 v0.5.0 debug，未安装/发布。`verify_static.py` 已按 v0.5.0 草稿更新，APK 一致性检查待正式发布时运行。  
> **2026-12-30 最新纠正（本段覆盖下文旧打包说明）：** 上一 APK 误用旧快照，内容只有旧单栏 3D 页面。现在 `web/build_web.py` **唯一读取根目录 `亲本画报.html`**，仅在 `</body>` 前注入 `web/android-adapter.js`，输出 `web/leaf3d.html` 与 `android/assets/www/index.html`（760,378 字节、SHA-256 `2c909927ed64d012c739b0d5286ea0911be1d9c6bfec2335a9803dccb630a512`）。根目录成品为 757,510 字节（`38c52d3e…`），新增可选 `window.QinbenHost.saveBlob`。`MainActivity` 新增通用 `beginImageExport/appendImageExport/finishImageExport/abortImageExport`：PNG 保存到 `Pictures/亲本画报/`，Live JPG 保存到 `Pictures/亲本画报3D/`；适配器同时恢复 `QinbenPosterHasContent` 返回键保护。当前正确草稿在 `draft-apk-v0.5.0-from-root/`（452,400 字节、SHA-256 `4bc63c23d5605c0ecac3fcd1da1ef9e481b2254f3078de7f915453f29fa59451`）。新测试 `tests/run-android-package.mjs` **11/11 通过**；`tests/verify_static.py` 对新草稿全部通过；旧快照、旧 CSS/JS 和归档的旧单页测试均不再参与当前 APK 构建/验证；`dist` 仍为 v0.4.0。
> 上一轮读取的参数截图（341×478）：立体强度 200%、叶片厚度 70、光源方向 自动横扫、光影强度 300%、光源大小 50%、射灯夹角 15°、循环快慢 100%、自动轻摆开启、自动扫光开启。灯光参数随功能删除，仅在此留档；本轮进一步把立体强度 200%、叶片厚度 70 和开启 3D 后的自动轻摆固定下来，不再提供调节项。

## 1. 项目定位与当前状态

这是从桌面单文件《亲本画报》派生出来的独立测试工程，不改动原 `D:\ai项目 花柱画报\亲本画报.html`，也不修改旧的 `qinben-poster-android` 工程。

当前目标：在熟悉的「亲本画布」上把叶片做出分层立体视差，并导出**能被小红书识别为 Live 图的单个 Motion Photo JPG**，不再交付独立 MP4。

当前完成度：

- 独立 HTML 可以在桌面 Chrome / Edge 离线运行。
- Android App 采用纯 Java WebView 壳，可安装到 Android 10 及以上系统。
- 已实现上传、3D 预览、Live 图 JPG 生成、保存到系统相册、系统图片分享。
- v0.2.0 已通过浏览器 28 项测试、静态校验、Androidbox 模拟器导出与分享验证；发布版可安装启动。
- v0.3.0 已通过浏览器 36 项测试和静态校验；独立 HTML、发布/调试 APK 已重新生成并签名，尚未在模拟器或真机安装验证。
- v0.4.0 已通过浏览器 42 项测试和静态校验；独立 HTML、发布/调试 APK 已重新生成并签名，尚未在模拟器或真机安装验证。
- APK 来源纠正（2026-12-30 深夜）：APK 网页现直接由根目录 `亲本画报.html` 注入 Android 保存适配器生成；`web/android-adapter.js` + 新原生通用保存桥接已生效。当前打包 HTML 为 760,378 字节、SHA-256 `2c909927ed64d012c739b0d5286ea0911be1d9c6bfec2335a9803dccb630a512`；`tests/run-android-package.mjs` **11/11 通过**，`tests/verify_static.py` 对新草稿全部通过。正式发布仍待用户确认与真机验证。
- 用户已在真机上验证 `candidate-motion-photo.jpg`：在小红书发布后显示 LIVE 动态。
- 尚未在真机上补验 **v0.2.0–v0.4.0 App 新导出的 JPG**，也未记录用户真机的具体机型、系统和小红书版本。

> 重要边界：交付的是普通 Motion Photo JPG，不是小红书专有的 3D 照片格式。Live 图的动态部分本身就是视频，所以「不生成 MP4」指最终产物是单张照片，不是独立 `.mp4` 文件；无法做到完全不产生视频数据。没有内置小红书 SDK，也没有直接发布接口。

## 2. 现在已经实现的功能

### 2.1 独立 HTML 的「亲本画布」

- 以 2026-12-29 从当前桌面《亲本画报》取得的只读快照为基线，快照为 10,504 行、539,891 字节，SHA-256 `288e535aadc82c6d58507edcd0f2b67e3755e08bf314cac43ef9ff9360bd3b3c`。
- 保留四个上传槽：母本照片、父本照片、母本转色图、父本转色图。
- 本机图片选择、取消文件选择后的原有清空逻辑、读取/处理中禁用状态。
- JPG / PNG / WebP，单张上限 48 MB，主素材长边按约 2400px 处理（与原项目相同）。
- 透明边自动裁切；缩略图按主体裁边并居中。
- 点击已导入的照片进入选中态，可拖动位置、调大小、调旋转、恢复默认位置与大小。
- 四个卡片的缩略图右上角保留 × 清空按钮；清空只影响对应照片。
- 转色图按原规则贴靠所属亲本，可继续手动微调。
- 使用固定默认背景、品牌字样、系统日期、品牌 LOGO、母本/父本标注；这些内容在 3D 预览中保持不动。

### 2.2 预览图内的单按钮 3D

- 页签条整体隐藏，3D 页签和 `panel-photo3d` 面板不再生成；控制台直接显示亲本画布编辑内容。
- 预览画布 `.poster-frame` 内唯一的按钮用于切换「开启 3D / 退出 3D」；无照片时点击只显示 toast，不进入 3D。
- 3D 开启时编辑覆盖层被禁用，仍可用鼠标移动/单指拖动预览改变视角；再点按钮或按 Esc 退出并恢复 2D 编辑。导出期间按钮锁定。
- 母本照片与母本转色图共用一个深度组，父本照片与父本转色图共用另一个深度组；v0.4.0 起转色图也会按当前厚度绘制自己的叶片侧壁，但仍与所属亲本共用同一视差深度。父本照片存在时由父本绘制整组投影，转色图不重复叠加投影；父本缺失时转色图自行绘制投影。
- 从透明轮廓生成厚度侧壁和投影；叶面直接使用未经受光处理的原图；背景、文字、LOGO、日期固定，不随视角变形。
- 支持鼠标移动（桌面浏览器）、单指拖动（手机）改变视角；松开后平滑回正。
- 不再提供「立体强度」「叶片厚度」滑杆或数值；绘制与导出固定使用 `PHOTO3D_STRENGTH = 2`（200%）和 `PHOTO3D_THICKNESS = .7`（70），200% 时视差位移为 100% 的两倍。
- 当前 HTML 已彻底删除灯光功能：没有光源方向、光影强度、光源大小、射灯夹角、循环快慢或自动扫光控件，也没有 `photo3dLight*`、`PHOTO3D_LIGHT*`、`photo3dBuildLit`、光束/受光贴图或动态光照代码。叶面直接绘制 `geometry.work` 原图，不叠加任何受光、压暗、高光或光斑；保留厚度侧壁、投影、组投影规则与分层视差。
- 不再提供自动轻摆复选框、轻摆方式下拉框或状态文字；3D 按钮开启后即持续执行经典自动轻摆，预览与导出共用同一轨迹。
- 轻摆固定为 **3 秒**无缝循环的经典轨迹：`x=1.38·sinθ, y=0.27·sin(2θ+π/2)`，与 v0.4.0 的经典模式一致。渲染视角范围 ±1.5，手动拖动仍映射 ±1，幅度不变。
- 透明底 PNG / WebP 才能沿叶形立体化；不透明 JPG 或整张照片按有厚度的相纸处理，只通过 toast 提示，不再有面板说明或状态栏。
- 预览使用最长边约 720px 的深度素材，导出时重建最长边约 1100px 的素材并缓存；按源画布缓存，替换照片后自动失效。
- 模型准备完成前不开始导出；导出按钮文字显示准备/生成/封装/保存进度，不再有 3D 状态栏。导出期间锁定导出按钮与 3D 切换按钮，结束后恢复；强度、厚度和轻摆轨迹固定，无需参数快照。

### 2.3 Live 图（Motion Photo JPG）导出

- 点击导出按钮「导出 Live 图（JPG）」后生成**单个 JPG**：
  - 静态画面：1080 × 1920 JPEG（画布质量 0.95）；
  - 动态部分：1080 × 1920、30fps、3 秒、90 帧、H.264、无音轨；
  - 结构：`[JPEG（含 XMP APP1）][MP4 视频数据]`；
  - XMP 写入 `GCamera:MotionPhoto="1"`、`GCamera:MotionPhotoVersion="1"`、`GCamera:MotionPhotoPresentationTimestampUs="0"`、旧版 `GCamera:MicroVideo`/`MicroVideoOffset` 字段，以及 `Container:Directory` 中 Primary 与 MotionPhoto 的 MIME/长度。
- 动态视频仍优先由 WebCodecs H.264 + 内嵌 mp4-muxer 5.2.2 生成；WebCodecs 不可用时尝试 MediaRecorder，两者都不可用时给出明确错误，不生成 WebM 冒充 Live 图。固定强度/厚度同时作用于 90 帧视频和封面静态图。
- 浏览器模式直接下载 `hzhb3d<时间>.jpg`，MIME 为 `image/jpeg`。
- App 模式通过原生桥保存到系统相册 `Pictures/亲本画报3D/`，用 toast 提示保存结果；导出栏中显示次要「分享」按钮。
- 旧的 2D 海报导出代码仍留在派生 HTML 中，但界面上的导出按钮已被 Live 图导出接管并拦截，不会误导出普通 2D PNG；导出栏仅在 3D 开启时显示。
- v0.2.0 **不再提供独立 MP4 导出**；内嵌视频仍然存在，因为 Motion Photo 必须有动态数据。

### 2.4 Android WebView App

- 已发布 v0.4.0：应用名「亲本画报 3D」，包名 `com.jiawei.qinben3d`，versionCode 4。未发布 v0.5.0 草稿：应用名「植物亲本画报」，启动图标换为项目 LOGO（自适应/单色/圆形/传统密度），包名与签名密钥不变，versionCode 5；仍在 `draft-apk-v0.5.0/`，暂缓发布。
- 最低 Android 10（API 29），目标 Android 16（API 36）。
- 纯 Java 原生 Activity + WebView，加载 APK 内 `assets/www/index.html`；不使用 Gradle、AndroidX、Capacitor 或网络服务。
- 清单不申请任何权限，包括没有 `INTERNET`；WebView 拦截外部导航。
- 系统图片选择器（`ACTION_GET_CONTENT`，图片多选）和取消处理；选图结果延迟 320ms 回传，规避首次解码时序问题。
- 全面屏安全区、状态栏/导航栏、输入法弹出时的宿主 padding 处理。
- 返回键退出保护：页面有照片时弹确认框，支持继续编辑或放弃退出。
- WebView 渲染进程异常退出时提示并重建页面。
- 网页把 Live 图 JPG 按 192 KiB 分块 Base64 传给原生层；桥接方法：
  - `beginLivePhotoExport(fileName)`
  - `appendLivePhotoExport(base64Chunk)`
  - `finishLivePhotoExport()`
  - `abortLivePhotoExport()`
  - `shareLastLivePhoto()`
- 原生层把文件写入缓存后插入 `MediaStore.Images`：`Pictures/亲本画报3D/`，MIME `image/jpeg`，无需存储权限。
- 原生层保存最后一次导出图片的 MediaStore 内容 URI；分享使用 `Intent.ACTION_SEND`、类型 `image/jpeg`，并授予临时读取权限。
- 发布版关闭 WebView 远程调试；调试版开启，便于 CDP 验证。
- 签名材料：`keystore/leaf3d-release.jks`、`keystore/keystore.properties`；APK 为 v3 签名，证书 SHA-256 `c28abf60888854ddfd876ea0908275f262b41d95aaf155e17e2edb4e7a50d8b3`。

### 2.5 构建与测试工程

- `web/build_web.py` **直接读取项目根目录 `亲本画报.html`**，只在唯一 `</body>` 前注入一次 `web/android-adapter.js`，输出 `web/leaf3d.html` 与 `android/assets/www/index.html`。两个输出字节一致且都是 760,378 字节（`2c909927…`）；不再读取旧快照 `web/source/original.html` 或旧 `photo3d.css/js`。当前正确草稿 `draft-apk-v0.5.0-from-root/` 即由该输出打包，`dist/` 仍为 v0.4.0（未发布，因此 `verify_static.py` 默认核验新草稿）。
- `build-apk.ps1` 无 Gradle 手工构建：aapt2 → javac → d8 → jar → zipalign → apksigner → 生成 `dist/build-info*.json`。
- 工具链位于 `.toolchain/`：Microsoft Build of OpenJDK 17.0.21.1、Android SDK Platform 36 的 android.jar、Build-Tools 36.0.0。
- `tests/run-android-package.mjs`：真实 Chrome CDP 测试，加载 `android/assets/www/index.html` 并注入模拟原生桥接，当前 **11 项**：网页来自根目录五栏目/毛玻璃/手机滚动成品、适配器与宿主就绪、手机导出栏仍贴底、返回键内容保护、PNG 走宿主并校验 1440×2560 PNG 字节签名、Live 图走宿主并校验 JPEG/Motion Photo、失败中止与按钮恢复、无桥接不启用宿主、无未预期错误/外部请求。旧单页测试已归档到 `backups/run-photo3d-browser-旧单页测试.mjs`。
- `tests/verify_static.py`：校验快照、HTML、APK、权限、版本 0.4.0、Live 图标签/桥接、XMP 标记、页签条隐藏、3D 面板与面板控件缺席、预览内单个 3D 按钮、固定强度/厚度常量、灯光代码不存在、叶面使用原图、1.5 倍摆动/转色图厚度逻辑与资源哈希。HTML 侧断言已更新；因 APK 未重建，完整脚本在 APK 哈希一致性处预期失败。
- `tests/inspect-mp4.mjs`：v0.1.0 遗留的独立 MP4 解码脚本，仍可用于检查内嵌视频。
- `tools/android-cdp-eval.mjs`、`tools/android-upload-fixtures.mjs`、`tools/android-export-watch.mjs`：调试版 WebView 的 CDP 验证辅助。
- `tools/livephoto-spike/`：Live 图可行性验证的素材生成、嵌入视频提取、解码校验和 APK 静态扫描工具。

## 3. 怎么运行

### 3.1 直接安装发布 APK（当前 APK 为 v0.4.0，不含本轮 HTML 新功能）

```text
D:\ai项目 花柱画报\leaf3d-app\dist\qinben-3d-v0.4.0-release.apk
```

普通 Android 设备（开启 USB 调试且已连接 adb）：

```powershell
adb install -r .\dist\qinben-3d-v0.4.0-release.apk
```

也可以把 APK 传到 Android 10+ 手机后手动安装。不需要联网，不需要额外安装运行库。

Androidbox（实例 `Main`）：

```powershell
D:\azmnq\androidbox-cli.exe install Main .\dist\qinben-3d-v0.4.0-release.apk
D:\azmnq\androidbox-cli.exe launch Main com.jiawei.qinben3d
D:\azmnq\androidbox-cli.exe list
```

直接使用 Androidbox 的 adb 前设置：

```powershell
$env:ADB_SERVER_SOCKET = 'tcp:127.0.0.1:5137'
D:\azmnq\Androidbox\sdk\platform-tools\adb.exe devices
```

`dist/` 里仍保留 v0.1.0–v0.3.0 的旧 APK 作为历史版本；当前最新 APK 仍是 v0.4.0。本轮仅做 HTML，未重建 APK。

### 3.2 在电脑浏览器里运行独立 HTML

直接双击或用 Chrome / Edge 打开：

```text
D:\ai项目 花柱画报\leaf3d-app\web\leaf3d.html
```

也可直接取用独立交付副本 `dist/leaf3d-sway-beam-html-test.html`（与 `web/leaf3d.html` 字节一致）。

操作：

1. 在「亲本画布」上传透明底 PNG / WebP 叶片，可同时放入四张。
2. 拖动、缩放、旋转照片，调好位置。
3. 在预览图右下角点击「开启 3D」。3D 会按固定的立体强度 200%、叶片厚度 70 播放经典自动轻摆；拖动画面改变视角，点「退出 3D」回到 2D 编辑。所有 3D 调节项和说明面板已移除。
4. 3D 开启后，底部导出栏出现；点「导出 Live 图（JPG）」，文件进入浏览器下载目录，约 3–4 MB 的单个 JPG（内含 3 秒视频）。

### 3.3 Android App 内使用

1. 打开「亲本画报 3D」，在「亲本画布」点四个照片框，从系统选择器选图。
2. 在预览图右下角点击「开启 3D」，预览按固定参数播放经典自动轻摆；拖动画面可改变视角。
3. 点底部出现的「导出 Live 图（JPG）」。完成后，文件保存在系统相册 `Pictures/亲本画报3D/`，并用 toast 提示结果。
4. 到小红书发布页，从相册中选择这张 Live 图。**相册路径是目前最稳妥的流程**；直接从系统分享面板发给小红书是否保留实况尚未在真机区分验证。
5. App 内可点导出栏中的「分享」调起系统分享面板；Androidbox 没有小红书，这一步只在模拟器验证到系统分享面板。

### 3.4 从源码重新构建

本轮只生成 HTML，**未运行 APK 构建**。后续确认要把当前 HTML 打包进 APK 时再执行：

在本机工具链已放置好的情况下：

```powershell
cd D:\ai项目 花柱画报\leaf3d-app

# 生成 HTML 并构建 v0.4.0 发布 APK
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1

# 生成调试 APK，开启 WebView 远程调试
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-apk.ps1 -DebugBuild
```

如果工具链移动了，可设置：

```powershell
$env:QINBEN3D_JAVA_HOME   = 'C:\path\to\jdk-17'
$env:QINBEN3D_BUILD_TOOLS = 'C:\path\to\build-tools\36.0.0'
$env:QINBEN3D_ANDROID_JAR = 'C:\path\to\platforms\android-36\android.jar'
```

### 3.5 跑测试

```powershell
node .\tests\run-android-package.mjs
python .\tests\verify_static.py
```

当前记录：

- 当前 Android 打包页面与保存桥接：**11/11 通过**。加载 `android/assets/www/index.html`，确认根目录五栏目/毛玻璃/手机滚动/导出栏贴底、适配器与宿主钩子就绪、返回键内容保护、模拟 Android 桥接的 PNG 与 Live 图保存字节签名及 Motion Photo、失败中止与按钮恢复、无桥接时宿主不启用、无未预期错误或外部请求。
- 静态校验：`python .\tests\verify_static.py` 对 `draft-apk-v0.5.0-from-root/build-info.json` **全部通过**：打包 HTML 等于根目录成品注入一次适配器后的结果、APK 内网页与打包 HTML 一致、签名（v3，证书 `c28abf60…`）、包名、版本 v0.5.0/versionCode 5、无权限、`dist` 仍为 v0.4.0 全部核对通过。旧单页浏览器的 42/42 记录仅属于旧网页，已不再代表当前 APK。
- Androidbox：以下模拟器记录来自 v0.2.0（Android 16 / 模拟器，WebView 133.0.6943.137）；v0.3.0/v0.4.0 尚未重新安装验证。

独立检查导出的 Motion Photo JPG：

```powershell
$inspector = '.\.toolchain\livephoto-node\node_modules\live-photo-inspector\bin\live-photo-inspector.js'
node $inspector .\test-artifacts\photo3d-live-sample.jpg
node $inspector .\test-artifacts\photo3d-live-android.jpg
```

### 3.6 调试版 WebView 连接

调试包会开启 WebView 远程调试。查询 socket 名：

```powershell
$env:ADB_SERVER_SOCKET = 'tcp:127.0.0.1:5137'
D:\azmnq\Androidbox\sdk\platform-tools\adb.exe -s emulator-5580 shell "cat /proc/net/unix | grep webview_devtools"
```

把实际的 `webview_devtools_remote_<pid>` 转发到 TCP 端口后运行辅助脚本，例如：

```powershell
adb forward tcp:9223 localabstract:webview_devtools_remote_<pid>
node .\tools\android-cdp-eval.mjs "JSON.stringify({tab:document.querySelector('.tab.is-active')?.dataset.tab})"
```

## 4. 当前验证到了哪一步

### 4.1 用户真机确认

2026-12-30，用户在本会话中反馈 `candidate-motion-photo.jpg` 在真机上测试成功，并在确认问题中选择：

- 成功位置：**「小红书发布后显示 LIVE 动态」**；
- App 导出方式：**「用 Live 图导出替换 MP4」**。

因此 Motion Photo 单 JPG 路线判定为可行，并已实现 v0.2.0。边界：

- 这是用户反馈，没有提供手机型号、Android/小红书版本、截图或第二账号查看结果；本机模拟器也无法安装小红书，所以本报告不把它写成自动化复现。
- 用户测试的是验证素材 `candidate-motion-photo.jpg`，不是 v0.2.0 App 新导出的文件。

### 4.2 浏览器端

- 旧单栏 HTML 的历史浏览器记录为 **42/42 通过**（仅适用于旧页面，已不再用于当前 APK）；当前 APK 使用根目录五栏目成品，由 `run-android-package.mjs` 11/11 验证，根目录 UI/3D 由根目录 `run-3d-merge.mjs` 51/51 和 P0 验证。
- v0.4.0 为 42/42 通过：新增射灯控件默认值与范围（光源大小 10–100% 默认 50%、自动循环默认开启且方向滑杆禁用）、关闭自动循环后手动定光、自动射灯画面随时间变化、关闭后画面固定、立体强度 200% 不被夹回、0/100/200% 画面互异、光影强度可设 300% 且 0/100/200/300% 画面互异、光源大小 10/50/100% 画面互异、导出期间锁定全部 3D 控件（含新控件）、导出后恢复（自动光源开启时方向滑杆保持禁用）、仅保留转色图时厚度 0/100 画面不同、非默认参数导出和 Motion Photo 结构校验。
- 保留的原有覆盖：空图拦截、四张上传、3D 画面与 2D 不同、自动轻摆、拖动视角、退出 3D 视觉恢复 2D、导出的文件是 `.jpg` 且以 JPEG 开头、包含 Motion Photo XMP/容器目录、MP4 紧跟在 JPEG EOI 后、静态图可解码为 1080×1920、内嵌视频可解码为 1080×1920、3 秒、前后帧不同、不透明照片提示、390×844 不溢出、无外部请求和控制台错误。返回 2D 的断言采用像素容差：本机不同次运行的 Chrome 画布栅格化在 2D 重绘后有时出现每通道 1–11/255 的舍入差（meanAbs≈0.56、无 3D 残留），阈值 meanAbs<1、max≤16。
- 浏览器导出的样本：`test-artifacts/photo3d-live-sample.jpg`（当前使用固定参数：经典轻摆、强度 200%、厚度 70，无灯光参数；单次编码字节可不同）。
- 日志：`test-artifacts/browser-test.log`。

### 4.3 Androidbox 模拟器

本轮 HTML 迭代未重建 APK、未重新跑 Androidbox；以下为 v0.2.0 的既有记录：

- 调试版通过 CDP 上传四张透明测试叶片，进入「3D 短片」，点击「导出 Live 图（JPG）」。
- 导出约 **37 秒**；保存为 `Pictures/亲本画报3D/hzhb3d20261230135013.jpg`，2,217,920 字节，SHA-256 `799d805dd423142cda65e7c430634f796fc67a99f6e6278c53506ee61f6b047f`。
- MediaStore 图片库记录为 `image/jpeg`、1080×1920、`Pictures/亲本画报3D/`，XMP 列为 BLOB。
- 独立检查器 `live-photo-inspector`：`motion-photo — healthy`，JPEG 结束位置 187,624，追加视频 2,030,296 字节，MicroVideoOffset/容器长度/文件大小一致。
- 内嵌视频 H.264、1080×1920、3.000 秒、90 帧；0.2 秒与 2.0 秒抽帧哈希不同（`ff3b5b4c…` vs `39ac345d…`）。
- 系统分享面板显示「Sharing image」和图片预览，说明保存/分享都已按图片类型工作。模拟器未安装小红书，因此没有测试直接发给小红书。
- 发布版 APK 覆盖安装后启动成功，前台 `com.jiawei.qinben3d/.MainActivity`，versionName 0.2.0 / versionCode 2。
- 证据：`test-artifacts/photo3d-live-android.jpg`、`test-artifacts/android-live-inspector.txt`、`test-artifacts/livephoto-android-observation.txt`、`test-artifacts/livephoto-android-export.png`、`test-artifacts/livephoto-android-share.png`。

### 4.4 静态与产物

- 当前打包 HTML：760,378 字节，SHA-256 `2c909927ed64d012c739b0d5286ea0911be1d9c6bfec2335a9803dccb630a512`；由根目录成品（757,510 字节、SHA-256 `38c52d3e2541e9a306371d1ef26fb3658dd2d6f61118f88aecfcb94daae4b2d6`）注入一次 Android 适配器生成。
- 当前适配器：`web/android-adapter.js` 2,823 字节，SHA-256 `a9f5062f8877f8b753a57c95e5d6fe4ff88e880e131bec9f0e23478b810bbaa7`。旧 `dist/leaf3d-sway-beam-html-test.html` 仅为旧单页历史副本，不再与当前 `web/leaf3d.html` 对应。
- v0.4.0 历史 HTML 为 680,073 字节（SHA-256 `d0a2c87e…`），旧副本 `dist/leaf3d-v0.4.0-standalone-test.html` 保留。
- 发布 APK v0.4.0：172,932 字节，SHA-256 `033b18e2a34a8770747d2b096da39b353cf98cd23d87cac8fd62a56cf9ab7933`（仍内嵌 v0.4.0 旧 HTML，不含本轮改动）。
- 调试 APK v0.4.0：172,931 字节，SHA-256 `a64e61e38da9c383adea144a993228a0d2498b08731e79ac37dff9eb5392fcf6`（仍内嵌 v0.4.0 旧 HTML）。
- 发布/调试 APK 沿用同一签名证书（SHA-256 `c28abf60888854ddfd876ea0908275f262b41d95aaf155e17e2edb4e7a50d8b3`），v3 签名；包名 `com.jiawei.qinben3d`，目标 API 36，无任何权限。
- **正确的新验收草稿** `draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk`：452,400 字节，SHA-256 `4bc63c23d5605c0ecac3fcd1da1ef9e481b2254f3078de7f915453f29fa59451`，内嵌当前打包 HTML（`2c909927…`）；构建元数据记录 `sourceHtml=亲本画报.html`、`rootHtmlSha256`、`adapterSha256`、`htmlSha256`、`webAssetSha256`。仅本地验收，未安装/发布；`dist/build-info.json` 已恢复 v0.4.0 原字节（SHA-256 `1c1b37a7dfb619d60e49aac02ad1a1dc81e76428686d3704a7e9b9472633118d`）。上一错误草稿已归档到 `backups/invalid-draft-v0.5.0-old-3d-ui/`。
- 构建备注：本机 Windows PowerShell 5.1 会把 `javac` 的弃用 API 提示写到 stderr，并在 `build-apk.ps1` 的 `$ErrorActionPreference='Stop'` 下误判为终止错误；本轮未改构建脚本，使用临时副本将该项改为 `Continue` 并按原脚本的退出码断言核算成功，构建后临时副本已删除。

## 5. 目前已知的遗留问题与限制

### 5.1 平台与验证边界

1. **v0.2.0–v0.4.0 新导出的文件还没有在真机小红书发布验证**；当前 HTML 开发迭代也只做了浏览器验证。用户成功的是验证素材；所有新版导出文件都必须再走一次真机发布闭环。
2. **直接分享 vs 相册选图未区分**。用户成功发布时具体使用的入口没有记录；如果系统分享面板直接交给小红书不保留实况，应明确以「相册选图发布」为准。
3. **缺少第二账号与刷新持久性证据**，也缺少用户真机的型号、系统、小红书版本和截图。
4. **不是小红书原生 3D 照片**。输出是普通 Motion Photo JPG，Live 动态是平面视差视频；不能实现平台自己的“倾斜手机改变视角”模型。
5. **Live 图内部必然有视频**，单个 JPG 数 MB；如果平台或第三方工具丢弃末尾视频/XMP，实况效果会丢失。App 不会生成独立 MP4 作为正式产物。

### 5.2 功能范围

1. 当前只保留「亲本画布」；没有「文案」「背景」「多叶画布」「母本拓印」入口。
2. 文案、背景、日期、LOGO、母本/父本名称固定。
3. 导出固定为单个 Live 图 JPG：静态 1080×1920、动态 3 秒/30fps/无音轨；不能改时长、音频或码率。
4. 没有草稿保存、自动恢复、撤销/重做、工程导入导出或云端账号；退出后照片和设置会丢失，已保存的 Live 图不受影响。
5. 没有自动抠图；不透明 JPG 只能按「相纸厚度」处理，透明底 PNG/WebP 才能沿叶形立体化。
6. 立体是 2.5D 分层视差，不是实体 3D 模型；高度重叠、复杂孔洞或极细叶柄的深度效果未专项验证。
7. 当前 HTML 已移除全部灯光功能，叶面没有射灯、光束、浮雕明暗或高光，直接输出未受光处理的原图，只保留厚度侧壁、投影和分层视差。200% 立体强度叠加 1.5 倍经典轻摆时位移较大，贴近海报边缘的叶片可能被画布裁切。Live 图固定 3 秒。

### 5.3 Android 兼容性与性能

1. 完整导出目前只在 Android 16 模拟器（API 36，WebView 133）上跑通了 v0.2.0；v0.3.0/v0.4.0 新 APK 尚未在模拟器或真机安装导出。Android 10–15、厂商 ROM、真实手机硬件编码器未覆盖。
2. 模拟器一次导出约 37 秒；低端设备可能更慢，没有导出取消按钮和剩余时间预估。
3. 依赖 WebCodecs H.264 和 Canvas；旧版 System WebView 可能不支持。MediaRecorder 回退只保留代码路径，尚未在真机验证。
4. 没有真实手机上的内存、发热、后台切换、锁屏或中断导出压力测试。
5. 系统分享面板只验证了会以图片类型打开；模拟器没有小红书，真实 App 接收结果未测。

### 5.4 工程维护风险

1. 桌面《亲本画报》和旧 Android 项目仍可能继续变化；本测试工程不会自动同步快照。
2. 根目录成品注入适配器后的打包 HTML 当前 760,378 字节；根目录本身保留历史隐藏旧代码，后续精简需要谨慎。
3. `mp4-muxer 5.2.2` 已内嵌且带 MIT 许可，但上游不积极维护；用于生成 Live 图内嵌视频，升级时需重新验证。
4. 新签名密钥保存在本机 `keystore/`，未纳入公开交付；后续同包名升级必须继续使用同一密钥，不能丢失或公开。
5. 工程没有 Git 仓库和 CI；`.toolchain/`、`build/`、`keystore/` 下的私钥等已由 `.gitignore` 排除。
6. 本轮为验证 Live 图路线在 `.toolchain/livephoto-node/` 安装了额外 Node 库和 APK；不随 App 分发。
7. 自动测试未覆盖真实系统的「选四张真图 → 导出 → 小红书发布」点击链；仍需要真机手工验收和截图记录。

## 6. 下一步开发计划

### P0：真机闭环（最优先）

1. **v0.4.0 模拟器/真机发布验证**
   - 当前最新 HTML 的“单按钮 3D、无 3D 调节项、固定强度/厚度”改动尚未打包进 APK；下轮先用 `build-apk.ps1` 构建新版本并同步更新 `verify_static.py` 的版本/结构断言，再安装验证。
   - 在模拟器和真实 Android 手机安装新版本 APK，先确认页签条隐藏、预览内 3D 按钮可用、无 3D 面板与调节控件、叶面无受光处理且转色图厚度正常，再导出 Live 图。
   - 用真实透明底叶片完成 3D 预览，点「导出 Live 图（JPG）」。
   - 在系统相册确认文件为 `Pictures/亲本画报3D/hzhb3d<时间>.jpg`。
   - 从**相册**在小红书发布，确认选图/预览出现实况，发布后笔记显示 LIVE 动态，重进页面仍可播放。
   - 补充第二账号查看和截图；记录手机型号、Android 版本、小红书版本、导出文件大小与耗时。
   - 验收标准：v0.4.0 App 导出文件在真机小红书发布后显示 LIVE；这不仅是对 `candidate-motion-photo.jpg` 的验证。
2. **确认分享路径**
   - 对比「相册选图」与「系统分享面板直接发给小红书」；若后者不保留实况，把相册路径写死在操作提示中，并评估分享按钮是否保留或改成只打开相册。
3. **兼容性**
   - 至少两台不同 Android 版本/厂商设备；测冷启动、真实选图四槽、透明 PNG、不透明 JPG 警告、3D 准备、Live 图导出、相册落盘、分享面板。
   - 检查低端机耗时和 H.264 编码是否失败；必要时改原生 MediaCodec 编码或优化尺寸/码率。

### P1：让测试页达到稳定原型

1. 用真实叶片调默认立体强度/厚度/投影，确保不同背景和压缩后视差仍明显。
2. 增加导出取消/进度预估；评估失败重试和状态提示。
3. 评估导出 3 秒、30fps、8Mbps 是否最适合小红书；若平台压缩后细节不足，再调整码率或静态图质量，但必须保持 Motion Photo 格式通过校验。
4. 决定是否并入原《亲本画报》及旧 Android App：优先把已验证的 Live 图导出模块合回主项目，避免两套编辑器长期分叉；若合回，需重新验证原项目的文案/背景/LOGO/母本拓印与 Live 图桥接。
5. 如采用独立 App，再补文案、背景、LOGO、亲本名称等编辑入口，并逐一验证输出仍是可识别的 Live 图。

### P2：后续工程化与体验

1. 草稿自动保存/恢复（IndexedDB）与清除入口。
2. 撤销/重做、记住 3D 参数。
3. 不透明照片的本地抠图或手动描边（不接在线服务）。
4. 把 Androidbox 系统选图、导出、MediaStore 检查写成可重复脚本；补发布版端到端回归和 CI。
5. 建立 Git 仓库，明确忽略 `.toolchain`、`build`、签名私钥；固化工具链准备脚本和版本更新流程。
6. 在准备公开商店分发时再补隐私政策、截图和商店资料。

### 暂不做

- 不冒充或模拟小红书原生 3D 照片格式。
- 不接入小红书未公开接口或非官方自动发布方案。
- 不加入云同步、账号、联网统计或在线抠图服务；继续保持纯离线。
- 按已确认方向，不再恢复独立 MP4 导出；如未来要恢复，需要重新确认产品路线。

## 7. 关键文件索引

| 路径 | 用途 |
| --- | --- |
| `web/source/original.html` | 历史只读快照，不再参与 APK 构建 |
| `web/photo3d.js`、`web/photo3d.css` | 旧单栏 3D 页面历史文件，不再参与 APK 构建 |
| `web/android-adapter.js` | 新 Android 保存适配器：分块调用原生通用图片保存、失败中止、`QinbenHost` 与返回键内容保护 |
| `web/build_web.py` | 新打包器：直接读取根目录 `亲本画报.html`，仅注入 Android 适配器，输出打包 HTML 与 WebView 资源 |
| `web/leaf3d.html` | 当前 Android 打包 HTML（760,378 字节，内容为根目录成品 + 适配器，不再是旧单页） |
| `dist/leaf3d-sway-beam-html-test.html` | 旧单页历史测试副本，不再对应当前 APK |
| `dist/leaf3d-v0.4.0-standalone-test.html` | 上一轮 v0.4.0 测试 HTML 历史副本 |
| `web/vendor/mp4-muxer.js` | MIT 许可的内嵌 MP4 封装库（用于生成 Live 图内嵌视频） |
| `android/java/com/jiawei/qinben3d/MainActivity.java` | Android WebView 宿主、选图、通用 PNG/JPG 分块保存桥接（PNG→`Pictures/亲本画报/`，Live→`Pictures/亲本画报3D/`）与历史图片分享 |
| `android/res/values/strings.xml` | App 名称、分享标题、相册相关提示 |
| `android/assets/www/index.html` | 构建生成的网页资源；与 `web/leaf3d.html` 字节一致（760,378 字节），来自根目录成品；dist APK 仍是 v0.4.0 旧包 |
| `build-apk.ps1` | 无 Gradle 构建脚本，当前 0.5.0 / versionCode 5；构建元数据记录根目录成品/适配器/打包 HTML 哈希 |
| `tests/run-android-package.mjs` | 当前 Android 打包页面/保存桥接 11 项测试（根目录五栏目、PNG/Live 宿主保存、失败恢复、无桥接回退、返回键保护） |
| `tests/verify_static.py` | 核对根目录成品 + 适配器 = 打包 HTML = APK 内网页，五个栏目/sourceHtml/哈希/权限/版本/签名/dist 未被覆盖 |
| `backups/run-photo3d-browser-旧单页测试.mjs` | 旧单栏页面的历史浏览器测试，不再适用于当前 APK |
| `tests/inspect-mp4.mjs` | 遗留的独立 MP4 解码工具 |
| `tools/android-*.mjs` | Androidbox 调试版 WebView 辅助 |
| `tools/livephoto-spike/` | Live 图可行性验证脚本与工具说明 |
| `test-artifacts/livephoto-verification/` | Live 图验证报告、素材、日志、真机自测包 |
| `test-artifacts/photo3d-live-android.jpg` | v0.2.0 Android App 实际导出的 Live 图样本 |
| `test-artifacts/photo3d-live-sample.jpg` | 当前 HTML 浏览器导出的 Live 图样本（经典轻摆、固定强度 200%、厚度 70，无灯光参数） |
| `test-artifacts/browser-test.log` | 最终浏览器测试日志 |
| `dist/qinben-3d-v0.4.0-release.apk` | 当前最新 APK（v0.4.0，不含本轮 HTML 新功能） |
| `dist/qinben-3d-v0.4.0-debug.apk` | 当前调试包（开启 WebView 远程调试） |
| `draft-apk-v0.5.0-from-root/` | **正确的未发布本地验收草稿**：根目录成品 + Android 保存适配器生成的 v0.5.0 release APK、idsig、build-info，不覆盖 dist 和旧草稿 |
| `backups/invalid-draft-v0.5.0-old-3d-ui/` | 无效历史草稿：误用旧快照生成的旧单栏 3D 页面，不再交付 |
| `keystore/` | 签名密钥和属性，后续升级必须保留 |
| `.toolchain/` | JDK、Android SDK、Live 图验证依赖和临时 APK；不随交付分发 |

## 8. 版本记录

- **v0.1.0**：独立 HTML + Android WebView APK，亲本画布、3D 预览、1080×1920/30fps/4 秒 H.264 MP4 导出、Movies 落盘、系统视频分享；浏览器 25/25、Androidbox 导出约 51 秒。
- **Live 图可行性验证（2026-12-30）**：从 3D 样片生成标准 Motion Photo 单 JPG、Apple 配对和对照素材；独立检查器与 Android 媒体库校验通过。小红书 APK 因 ABI 无法装入模拟器；静态扫描发现 MotionPhotoParser/OLive 相关标记。
- **用户真机确认（2026-12-30）**：用户确认 `candidate-motion-photo.jpg` 在小红书发布后显示 LIVE 动态，并选择用 Live 图导出替换 MP4。
- **v0.2.0（2026-12-30）**：导出替换为 Motion Photo 单 JPG，保存到 Pictures/亲本画报3D，图片类型分享；浏览器 28/28，Androidbox 导出约 37 秒，发布版安装启动通过。v0.2.0 新文件的真机小红书发布仍待补验。
- **v0.3.0（2026-12-30）**：立体强度上限 200%；自动轻摆位移幅度提升到 1.5 倍（预览/导出共用增益，手动拖动不变）；新增光源方向与光影强度 0–200%（只重算低分辨率受光贴图，默认外观保持，导出锁定参数快照）。浏览器 36/36、静态校验全部通过，独立 HTML 670,961 字节；发布/调试 APK v0.3.0 已重建并签名，尚未在模拟器/真机安装验证，真机小红书发布仍待补验。
- **v0.4.0（2026-12-30）**：光源改为射灯式光斑（静态浮雕明暗 + 低分辨率径向渐变光斑/压暗，按叶片透明轮廓裁切），方向默认 3 秒自动左右循环（可关闭后手动定光，`prefers-reduced-motion` 默认关闭）；新增光源大小 10–100%；光影强度上限 300%；转色图按所属深度组显示叶片厚度且不重复父本组投影。浏览器 42/42（返回 2D 使用像素容差以覆盖 1–11/255 的画布舍入差）、静态校验全部通过，独立 HTML 680,073 字节；发布/调试 APK v0.4.0 已重建并签名，尚未在模拟器/真机安装验证，真机小红书发布仍待补验。
- **HTML 开发迭代（2026-12-30，未重建 APK）**：新增轻摆方式下拉框（经典轻摆/左右横扫/上下呼吸/椭圆环绕，3 秒无缝循环，导出按所选方式逐帧渲染）；射灯改为照片顶边 `y=0` 向下发射的光锥，低分辨率光锥强度图按全部叶片透明轮廓并集裁切，统一叠加；新增射灯夹角 10–90° 默认 35°（控制光锥张角），光源大小改为控制亮芯范围/边缘柔化；隐藏/无版本号，APK 仍为 v0.4.0。浏览器 47/47 通过，当前 HTML 687,091 字节，独立副本 `dist/leaf3d-sway-beam-html-test.html`；`verify_static.py` 暂缓（APK 内资源仍是旧 HTML），未做新 APK/真机验证。
- **HTML 开发迭代 2（2026-12-30，未重建 APK）**：轻摆方式精简为经典/左右/钟摆（移除上下呼吸、椭圆环绕）；新增射灯循环快慢 25–200% 默认 100%；射灯光锥提高到 300×533 并采用 C2 平滑半影、外晕和小半径羽化，边缘更自然；移除光束外压暗，静态浮雕明暗固定，光影强度 0–300% 只缩放光束亮度、不改照片底色。浏览器 51/51 通过，当时 HTML 689,878 字节（`ba38ac5e…`）。
- **HTML 开发迭代 3（2026-12-30，未重建 APK）**：轻摆只保留经典轨迹并移除方式下拉框；射灯改为以 `soft-light` 与叶片像素混合，只输出明暗效果、不显示独立半透明色层，保留叶脉纹理；自动光源从正弦缓入缓出改为匀速左右往返的线性三角波，标签更新为「自动左右横扫」，循环快慢/夹角/大小/强度仍可调。浏览器 52/52 通过，当时 HTML 688,393 字节（`c76c2ec6…`）。
- **HTML 开发迭代 4（2026-12-30，未重建 APK）**：读取用户截图（立体强度 200%、叶片厚度 70、自动轻摆与自动扫光开启；灯光参数为自动横扫、300%、50%、15°、100%），将立体强度 200%、叶片厚度 70、自动轻摆开启保存为新默认值；随后**彻底删除灯光功能**：六个灯光控件、全部 `photo3dLight*/PHOTO3D_LIGHT*` 状态与函数、`photo3dBoxBlur`、固定浮雕受光 `photo3dBuildLit`、射灯/光锥/受光遮罩渲染和导出光照相位逻辑均已移除。叶面直接输出 `geometry.work` 原图，保留厚度侧壁、投影、组投影、视差和经典轻摆。HTML 侧静态断言改为默认值与灯光缺席检查；浏览器 41/41 通过，当时 HTML 660,903 字节（`948ca719…`），APK 未重建。
- **HTML 开发迭代 5（2026-12-30，未重建 APK，历史）**：删除整个「3D 短片」页签和 3D 面板，页签条不再显示；在预览画布内注入唯一的「开启 3D / 退出 3D」按钮。移除立体强度/厚度滑杆、自动轻摆复选框、3D 状态栏、全部说明文字及设置/同步/状态代码；强度 200% 与厚度 70 改为固定常量，3D 按钮开启后固定播放经典自动轻摆。导出栏仅在 3D 开启时出现，导出期间锁定导出与 3D 按钮，分享按钮移入导出栏并仅在 App 导出后显示；`window.QinbenPosterHasContent` 与 Android 桥接保留。HTML 侧静态断言改为页签/3D 面板/调节控件缺席和单按钮检查；浏览器 34/34 通过，当前 HTML 652,105 字节（`98e65587…`），独立副本 `dist/leaf3d-sway-beam-html-test.html`；APK 未重建，完整 `verify_static.py` 在旧 APK 哈希一致性处预期失败。
- **手机导出栏随内容滚动（2026-12-30，后被证实错误的历史草稿）**：当时仅在旧快照生成的旧单页上追加 `photo3d.css` 覆盖，生成了 `draft-apk-v0.5.0-export-bottom/`；该包内容不是根目录五栏目成品，现已归档到 `backups/invalid-draft-v0.5.0-old-3d-ui/`，不作为交付物。
- **APK 改为直接由根目录《亲本画报》生成（2026-12-30 深夜，当前）**：`web/build_web.py` 改为读取根目录成品并只注入一次 `web/android-adapter.js`；根目录 `downloadPosterBlob` 增加可选 `QinbenHost.saveBlob` 宿主分支；`MainActivity` 增加通用 PNG/JPEG 分块保存桥接，PNG 进 `Pictures/亲本画报/`、Live JPG 进 `Pictures/亲本画报3D/`；适配器提供返回键内容保护。根目录成品 757,510 字节（`38c52d3e…`）、打包 HTML 760,378 字节（`2c909927…`）；`run-android-package.mjs` 11/11 与 `verify_static.py` 全部通过。正确草稿 `draft-apk-v0.5.0-from-root/qinben-3d-v0.5.0-release.apk` 452,400 字节（`4bc63c23…`），未安装/发布；`dist` 仍为 v0.4.0。

更完整的过程、证据和限制见 [Live 图验证报告](test-artifacts/livephoto-verification/report.md)。使用说明见 [README.md](README.md)。
