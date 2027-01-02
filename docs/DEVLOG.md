# 开发日志

> 作者：黄瀚轩（GitHub `hhxpoint`）
> 记录原则：只写真实跑过的事。每条包含时间、目标、改动、验证与结论/风险。
> 不把“计划做”写成“已经做”，不为通过而通过。

## 2026-12-02 · 基线确认（v0.1.0）

- 环境：Windows x64 / Node 20.18.0 / npm 10.8.2。
- `npm run verify` 全量通过：
  - 类型检查：0 error。
  - 测试：54 通过，5 跳过（4 个题库 live + 1 个同步 live，按设计需要显式开关）。
  - 构建：55.91s，`out/main`、`out/preload`、`out/renderer` 产物齐全。
  - 冒烟：打开文件、命令面板、题库搜题/拉题面/建题解、`answer.py` 样例运行判 AC、同步面板渲染，全部 PASSED。
- 发现三处文档/元数据问题，列入本轮修正：
  1. `package.json` 的 `description` 是 UTF-8 被按 GBK 误读后的乱码；
  2. README 的 status 徽章还停在「M0 骨架」；
  3. README 技术栈写的是 isomorphic-git（规划中），实际 v0.1.0 用的是 GitHub REST API。
- 本轮目标：M1 中文输入法验收闭环、M5 语言服务（clangd/pyright）、M6 自动更新、v0.2.0 发布准备。

## 2026-12-02 · M1 中文输入法

- 现象：在 0.58 的 Monaco 里用合成 composition 事件测试不生效，文本区实际是
  `textarea.ime-text-area`（native EditContext），组合事件挂在 `EditContext` 对象上，
  不在 DOM textarea 上。这也意味着 IME 行为走的是实验性路径。
- 改动：编辑器显式 `editContext: false`，回到用了多年的 textarea 输入路径。
- 验证：冒烟新增 `ALGO_SMOKE_IME`，按 `compositionstart → compositionupdate ×2 → compositionend`
  注入「两数之和」；结果为 `"两数之和#include ..."`，光标列 5，PASSED。
- 边界：候选框的实际屏幕位置仍是系统输入法行为，自动化测试覆盖不到；`docs/M1-CHECKLIST.md`
  里的手工项保留，发布前仍需用真实搜狗/微软拼音看一眼。

## 2026-12-02 · M5 语言服务

- 架构：主进程负责子进程和 JSON-RPC；`MessageParser` 只接受 Content-Length 帧，
  协议错位直接重启服务器；渲染进程只做 Monaco 补全/悬停/诊断映射，不引入 monaco-languageclient
  （避免 Monaco 0.58 与 11.x languageclient 的版本绑定）。
- clangd：
  - 启动前扫描工作区生成 `compile_commands.json`（最多 3000 个 C/C++ 文件），
    用 `g++ -std=c++17 -fsyntax-only` 和 `--query-driver=<g++>` 让 clangd 拿到 MSYS2 头文件；
  - PCH 临时文件统一放到 `userData/lsp/tmp`，不依赖系统 TEMP；
  - 定义跳转过滤工作区外的系统头文件。
- pyright：
  - 支持 npm 全局安装的 `pyright-langserver.cmd`，Windows 下通过 `cmd.exe /d /s /c` 启动；
  - `workspace/configuration` 等服务器请求统一回空，避免初始化卡死。
- UI：
  - 状态栏 LSP 徽章 + 语言服务面板（路径、状态、版本、来源、重新检测、重启）；
  - 补全 / 悬停走 Monaco provider；F12 与 Ctrl+Click 走自定义跳转（单编辑器多标签
    不能依赖 Monaco 内置 `openCodeEditor`）。
- 验证：
  - `jsonrpc.test.ts` 5 项、`manager.test.ts` 3 项（真实子进程假服务器）全过；
  - 真实 clangd：`ALGO_LIVE_LSP=1 ALGO_CLANGD_PATH=...` 拉到 `push_back`；
  - 真实 pyright：`ALGO_PYRIGHT_PATH=...` 拉到 `append`；
  - 冒烟：假服务器走完整 IPC，真实 clangd 也跑通补全/悬停/跳转与面板；
  - F12 不是只调接口：冒烟里在 `completion.cpp` 按 F12，活动标签真的切到 `other.cpp`，
    说明自定义跳转 + 打开标签 + 定位这条链路通了。
- 已知限制：clangd 启动早期会打印一次 `driver clang not found`（编译数据库加载前的
  fallback 探测，不影响结果）；新文件补进编译数据库后如未生效，需要手动重启语言服务。
- 稳定性补丁：真实 clangd 冒烟出现过「状态已 ready 但第一次补全为空」。manager 现在对首次
  补全最多重试 4 次（每次 600ms），拿到结果或确认空后停止；真实 clangd 复测重新稳定拿到 `push_back`。

## 2026-12-02 · M6 自动更新

- 接入 `electron-updater 6.8.11`，`autoDownload = false`：检查 → 用户确认 → 下载 → 重启安装。
- 状态机独立在 `core/update/service.ts`，不 import electron，4 个单测覆盖
  available/progress/downloaded/error/disabled；`electron-updater.ts` 只做适配。
- 打包配置加入 GitHub publish；`dev-app-update.yml` 供开发时手动检查。
- 免安装版不启用自动更新：electron-builder 的 `PORTABLE_EXECUTABLE_DIR` 一旦存在就禁用，
  避免 portable 用户被引导去跑一个安装器。
- 产物名统一成 `Algo-Studio-<版本>-<arch>.exe`（连字符）。原因：electron-builder 会把
  `latest.yml` 里的空格压成连字符，而 GitHub 上传时把空格规范成点，v0.1.0 的
  `Algo.Studio-0.1.0-x64.exe` 与 `latest.yml` 的 `Algo-Studio-0.1.0-x64.exe` 对不上，
  自动更新会找不到安装包。v0.2.0 起产物名不再含空格。
- 注意：`dist:dir` 不生成 `app-update.yml`，必须用完整 `npm run dist`；Release 要上传
  `latest.yml` 和 blockmap，否则自动更新拿不到元数据。
- 端到端「旧版本下载安装新版本」必须等 v0.2.0 发布后才能验证，当前只完成到构建与单测。
- 真实检查（开发模式，GitHub 最新仍是 v0.1.0）暴露了历史问题：v0.1.0 Release
  没有上传 `latest.yml`，electron-updater 直接 404。v0.2.0 的 `latest.yml` 已生成，
  并与 `Algo-Studio-0.2.0-x64.exe` 的 sha512/size 逐字节核对一致；发布时必须一起上传。
- HTTP 错误会带 headers 和整段 stack，服务层现在只保留第一行（最长 300 字）进界面，
  完整错误仍通过 electron-updater 的 logger 打到控制台。

## 2026-12-02 · 工程加固

- 冒烟的 CDP 截图加 15s 超时并回退 `capturePage`，避免弹层/隐藏窗口偶发挂死拖到全局 120s。
- 基础截图移到 LSP/IME 步骤之前，保证 `out/smoke.png` 始终是稳定现场；IME 截图独立。
- 完整验证（2026-12-02 15:14）：类型检查 0 error；单测 68 通过 / 7 个 live 用例跳过；
  `npm run build` 通过；完整冒烟 PASSED（含 LSP 假服务器、F12 真跳转、真实 clangd、IME）。
- v0.2.0 打包完成：`latest.yml` 的 sha512/size 与 `Algo-Studio-0.2.0-x64.exe`
  逐字节一致，`app-update.yml` 已打进 `resources/`；`release/win-unpacked/Algo Studio.exe`
  实际启动并保持运行（只验证启动，未做安装器静默安装）。

## 2026-12-02 · v0.2.0 发布

- Release：<https://github.com/hhxpoint/algo-studio/releases/tag/v0.2.0>
- 附件（均已确认 `state=uploaded`）：
  - `Algo-Studio-0.2.0-x64.exe` — 120,575,457 字节
  - `Algo-Studio-0.2.0-portable.exe` — 107,073,219 字节
  - `Algo-Studio-0.2.0-x64.exe.blockmap` — 127,206 字节
  - `latest.yml` — 347 字节
- `latest.yml` 的 sha512/size 与本地安装器逐字节一致。
- CI：push `4e09d6b` 后 `CI` 运行 [46866286782](https://github.com/hhxpoint/algo-studio/actions/runs/46866286782) 通过。
- 发布后真实更新检查（开发模式，当前 0.2.0，GitHub 最新 0.2.0）：
  - 日志：`Checking for update` → `Update for version 0.2.0 is not available (latest version: 0.2.0, downgrade is disallowed)`；
  - 状态：`idle`，`已是最新版本`。这说明 Release 里的 `latest.yml` 已被正确读取。
- 仍未闭环：从 v0.2.0 下载并安装「下一个版本」需要等 v0.2.1；本次只验证了检查与元数据。

## 2026-12-02 · SignPath 签名准备

- 目标：走 SignPath Foundation 免费开源签名，证书发布者显示 `SignPath Foundation`。
- 仓库侧已完成：
  - README 增加 SignPath 要求的 **Code signing policy**、角色、MFA、隐私声明；
  - 新增 [PRIVACY.md](PRIVACY.md)、[CODE_SIGNING.md](CODE_SIGNING.md)、`CODEOWNERS`；
  - 新增 [`.signpath/artifact-configuration.xml`](../.signpath/artifact-configuration.xml)，
    对 NSIS / portable 两个安装器做 Authenticode 签名并限制产品名/版本/公司元数据；
  - 新增 `.github/workflows/release-signed.yml`：tag 构建 → 上传 artifact → SignPath
    人工批准 → 下载签名 → 重算 latest.yml/SHA256SUMS → 校验签名 → 创建 Release；
  - `build.win.signAndEditExecutable: false` 改为 `signExecutable: false`，
    让 electron-builder 保留版本/资源编辑，同时跳过本地签名（SignPath 在构建后签）。
- 尚未完成：SignPath 账号/申请/项目与 secret 需要账号所有者操作；项目 0 star，
  SignPath 对可执行程序有“可验证项目信誉”要求，存在被拒风险；备选 Certum €49/年。
- 签名后的 `latest.yml` 必须由签名文件重新计算；签名 Release 不再使用旧 blockmap。

## 2026-12-02 · SignPath Foundation 申请已提交

- 在 Edge InPrivate 窗口完成 <https://signpath.org/apply> 表单（普通窗口被 AdGuard 拦截）。
- 项目信息：Algo Studio / https://github.com/hhxpoint/algo-studio / MIT / Individual maintainer(s) /
  GitHub Actions / Developer Tools；下载页与隐私页均指向仓库。
- 联系人：黄瀚轩，联系邮箱按要求填写，**不写入仓库**。
- 页面返回：`Form submitted. Thank you, we'll be in touch soon.`
- 状态：等待 SignPath Foundation 人工审核。项目创建于 2026-11-29、0 star，
  对可执行程序的“可验证信誉”要求仍可能导致被拒；备选 Certum €49/年。
- 审核通过后：创建 Project、上传 artifact configuration、建 release-signing 策略、
  创建 CI user/API token、配置 GitHub variables/secrets，然后发 v0.2.1 签名版。

## 2026-12-02 · v0.2.1 内置工具链

- 目标：下载即用，不让用户配 PATH / 装 MSYS2 / 装 clangd / pyright。
- 内置（`vendor/toolchains` → `resources/toolchains`）：
  - w64devkit 2.11.0（GCC 16.2）C++ 编译器，裁剪掉 cmake/gdb/32 位等，只留 g++/as/ld/include/lib/libexec；
  - Python 3.12.8 embeddable；
  - clangd 23.1.0；
  - pyright 1.1.414（用 Electron 以 Node 模式启动，无需系统 Node）。
- 代码：
  - `toolchains.ts` 统一解析内置路径；`toolchain.ts`/`runner.ts` 优先内置，系统工具链兜底；
  - C++ 改 `-static-libgcc -static-libstdc++`，修复中文用户名/受限目录下 `ld returned 116`；
  - 编译器/语言服务临时目录放到每个 buildDir 下的 `tmp`；
  - LSP 状态增加「内置」来源，Pyright 内置入口。
- 验证：
  - `runner.test.ts` 内置 g++ 编译 + 运行 AC（5.9s）；
  - 真实 clangd / pyright live 测试走内置版本，分别拿到 `push_back` / `append`；
  - 开发版 UI 实测：C++ 样例 `1 2 → 3` 判 `AC · 通过 1033ms`；LSP 面板显示 `C++ clangd 已就绪（内置）`、`Python pyright 待启动（内置）`。
- 限制：Java / Rust 暂未内置；安装包显著变大。

## 2026-12-03 · v0.2.1 便携版实测与安装包

- 便携版 `Algo-Studio-0.2.1-portable.exe`（176,393,515 字节，SHA256
  `8b529244d861cbc3158f4c2ec51adf3faf9b0402eb6e782df1c93b2e09718af7`）
  在用户机器上从 `C:\Users\卒星轩\Downloads` 启动：
  - LSP 面板显示 `C++ · clangd 已就绪`，路径为
    `resources\toolchains\clangd\bin\clangd.exe`，版本 clangd 23.1.0，来源「内置」；
  - `Python · pyright 已就绪`，命令为安装包内的 `Algo Studio.exe`（以 Node 模式启动），
    版本 `bundled pyright`，来源「内置」；
  - C++ `a-plus-b.cpp`，样例 `1 2 → 3`：`AC · 通过 948ms`；
  - Python `a-plus-b.py`，同一组样例：`AC · 通过 286ms`；
  - 这台机器此前 C++ 报 `collect2.exe: error: ld returned 116`，内置 w64devkit +
    静态运行库后不再复现。
- 便携版每次启动都要把约 570MB 工具链解压到临时目录，首启约 2 分钟；
  慢在 portable 机制，不是应用启动或编译本身。
- 因此推荐 NSIS 安装版：`Algo-Studio-0.2.1-x64.exe`（222,132,202 字节，SHA256
  `312ebf153302dba68ec1945048cdac5adc881c78bd389c03a9411e3789510274`），
  安装一次后启动不再解压。
- `latest.yml` 已更新为 0.2.1，sha512/size 与安装器一致；blockmap 228K。
- 安装版实测（默认 per-user 目录
  `C:\Users\卒星轩\AppData\Local\Programs\Algo Studio`，占用约 986.6MB）：
  - 安装器走「仅为我安装」流程，未触发 SmartScreen；安装耗时约 5 分钟（Defender 扫描大量头文件）；
  - 安装后启动直接恢复演示工作区，C++ `a-plus-b.cpp`（期望输出 3）判 `AC · 通过 877ms`；
  - Python `a-plus-b.py` 判 `AC · 通过 192ms`；
  - LSP 面板显示 clangd / pyright 均「已就绪」「内置」，路径分别指向安装目录下的
    `resources\toolchains\clangd\bin\clangd.exe` 与 `Algo Studio.exe`（bundled pyright）。
- 结论：安装版满足「下载后不配环境直接写题」；便携版适合临时拷走，但首启解压慢。
- CI：干净检出没有 `.tmp`，`runner.test.ts` 直接 `mkdtemp` 报 ENOENT；`ae75bb2` 在三个
  真实子进程/LSP 测试里先 `mkdir`，[CI 47025381490](https://github.com/hhxpoint/algo-studio/actions/runs/47025381490) 通过。
- 待办：是否公开发布 v0.2.1（未签名）需确认；SignPath 仍审核中。

## 2026-12-03 · v0.2.2 可拖拽分栏与主题

- 版本：0.2.1 尚未公开发布，外观改动直接并入 0.2.2，避免同一个版本号对应两种界面。
- 分栏：
  - 新增 `Splitter`，文件树 / 编辑器之间、编辑器 / 运行面板之间都可以拖；
  - 指针捕获 + 边界钳制（侧栏至少给编辑区留 420px，运行面板之上至少留 150px）；
  - 双击复位、方向键微调（Shift 加速）、拖动时显示 px 提示；
  - 侧栏宽度与运行面板高度写入 `localStorage`，窗口缩小时自动收回合法范围；
  - Monaco 用 ResizeObserver 跟随重排，不需要重新挂载编辑器。
- 主题：
  - 新增 5 套预设：深海、石墨、北境、玫瑰暮色、晨光；「晨光」是完整亮色主题；
  - 强调色可跟随主题、选 8 种预设，或用取色器自定义；`--on-accent` 按亮度自动选黑/白前景；
  - 调色板同时生成 CSS 变量与 Monaco 主题，切换时界面和代码高亮一起变；
  - 状态栏「外观」入口，命令面板增加「外观与主题…」；
  - 尺寸、主题、强调色下次启动保留。
- 冒烟新增外观步骤：
  - 打开外观面板、切到晨光，断言 `documentElement.dataset.theme=dawn`；
  - 断言 Monaco 底色变为 `rgb(246, 247, 249)`，确认编辑器跟主题；
  - 点强调色预设，断言 `--accent` 写入；
  - 侧栏指针拖动 268→337、键盘 337→353，运行面板 248→264，双击均复位成功。
- 单测：新增 `themes.test.ts`（调色板完整性、强调色覆盖、Monaco 映射、本地持久化钳制），6 项通过；全套 75 passed / 7 skipped。
- 安装版实机：
  - `Algo-Studio-0.2.2-x64.exe`，222,218,470 字节，SHA256
    `7cb908bcf3b0adeeeef733abc89c6ac4e6483e4b5710cd5acd8fbe76e28f7cf7`；
  - 从 0.2.1 覆盖升级，重启后主题仍是上一次选的「北境」，确认 localStorage 生效；
  - 切到「晨光」后侧栏、编辑器、运行面板、状态栏一起变亮；原生标题栏按钮区域也跟着变浅，
    不再出现亮色界面右上角一块黑；
  - C++ 运行面板实测编译并运行完成，`OK · 运行完成 1386ms`。
- 本轮先出安装版；portable 与 `latest.yml` 留到公开发布前再打，避免重复压缩 570MB。

## 2026-12-12 · v0.3.0 丝滑化

- 目标：功能已经能跑，但「每敲一个字卡一下、每次运行重编译」的手感不达 VSCode 水准。
  本轮不加新面板，专门拆掉交互路径上的浪费。
- 渲染进程：
  - 新增 `state/documents.ts`：正文与保存基线放在普通 `Map`，不进 React；zustand 的
    `Tab` 只剩 path / name / dirty，且只有脏标记翻转时才 `set()`；
  - 光标位置拆到独立的 `statusStore`，状态栏的 `Ln/Col` 单独订阅，打字不再唤醒 App；
  - `Editor` 的内容与光标事件直接写文档表和 LSP 同步，不再走 props 回调；
  - 保存与运行都以 `documentText()` 为源，写盘后把「真正写下的内容」作为基线，
    写盘期间继续打字仍保持脏；关闭标签会释放文档，重新打开读磁盘新内容。
  - 文件树初次展开状态只初始化一次，刷新树不再整棵折叠；切换工作区用 key 重挂载。
  - 光标停止移动 1s 后记录位置；主进程的会话写入串行化，标签与光标两路保存
    不会抢同一个 `.tmp`。
- 运行：
  - C++ 编译缓存键为「源码 SHA-1 + 编译器路径 + 编译参数」，16 位哈希命名；
  - 命中且 exe 非空直接运行，`compileMs=0`、`cached=true`，编译警告从 `.log` 侧车读回；
  - 未命中先编译到 `.tmp`，成功才原子改名，失败删临时文件并判 CE；旧哈希产物自动清理；
  - 运行面板显示「编译缓存命中 · 运行 X ms」或「编译 X ms · 运行 X ms」。
- 语言服务：
  - 拆出 `core/lsp/compile-db.ts`：扫描、生成、读取、原子写入各自可测；
  - 会话先读磁盘缓存，启动 clangd 不等待全量扫描；1.5s 后后台重扫校对；
  - `didChange` 只追加当前文件一条记录，写入通过 promise 队列串行化。
- 启动与文件树：
  - 窗口创建与工作区扫描并行；根目录先授权再扫描，`workspace:tree` 复用进行中的扫描；
  - 扫描结果带 generation：启动恢复还没扫完时又打开新目录，旧结果不会盖掉新树；
    渲染进程刷新文件树时也核对 root，切目录后迟到的响应直接丢弃；
  - 递归 `fs.watch` + 350ms 去抖，忽略 `node_modules`/`.git`/`out` 等，渲染进程收到
    `workspace:tree-changed` 后自动刷新；
  - 题库创建题解后自动刷新文件树，并直接打开生成的 cpp/py 骨架。
- 验证（Windows x64 / Node 20.18.0）：
  - `npm run typecheck`：0 error；
  - `npm test`：16 个文件，88 passed / 7 skipped（4 个 live 文件按设计跳过），34.20s；
    新增 documents（6）、compile-db（4）、runner 缓存（1）与重写后的 store（7）；
    C++ 缓存用例真实断言第二遍 `cached=true`、`compileMs=0`，改一个字后重新编译；
  - `npm run build`：主进程 128.79kB、preload 3.56kB、渲染 8.85MB（约 1 分钟）；
  - `node scripts/smoke.mjs`：PASSED；2 个标签、Monaco 1166×806、主题切换、假 LSP
    补全/悬停/F12、题库建题、Python 样例 `AC · 通过`（运行 284ms）、运行面板拖拽、
    IME 注入全部通过；截图在 `out/smoke*.png`。
- CI：首次推送在 windows-latest 上把「喂 stdin」判成了 TLE——
  Python 解释器冷启动 2096ms，超过默认 2000ms 上限。判题用例统一把时限放宽到 10s
  （TLE 用例仍用 800ms 显式验证强杀），重跑
  [CI 48988831364](https://github.com/hhxpoint/algo-studio/actions/runs/48988831364) 通过。
- 风险 / 限制：
  - 文件树监听在部分网络盘不可用，已退化为「⟳ 手动刷新」；
  - 编译缓存只按内容与参数复用，不做过期清理之外的容量管理；
  - 光标位置停止移动 1s 后落盘；如果最后一秒内直接强杀进程，恢复的是上一次记录的位置。

## 2026-12-13 · v0.3.0 发布

- 本地出包（Windows x64，Node 24.22.1，electron-builder 26.18.0）：
  - `Algo-Studio-0.3.0-x64.exe` 222,223,267 B，
    SHA256 `f52dfaf8f273cedf2142811c9da3b7ab0c5a032b03bf97f01830d3e2cadf530b`；
  - `Algo-Studio-0.3.0-portable.exe` 176,485,395 B，
    SHA256 `4963e849039cb593d43d55b5f388b85708b61d70e47af1be3f36ce972a0f1459`；
  - `latest.yml` 与 `SHA256SUMS.txt` 由 `scripts/make-release-metadata.mjs` 重新生成。
- 内置工具链直接复用已发布 0.2.2 的 vendor 目录（`fs.cpSync` 规避中文用户名下
  robocopy 路径损坏），确认 `mingw64/bin/g++.exe`、`python/python.exe`、
  `clangd/bin/clangd.exe`、`pyright/langserver.index.js` 四个标记都进了安装包。
- 打包踩坑：electron-builder 走 GitHub 下载 Electron 41.7.1 时 600s 超时；
  设置 `ELECTRON_MIRROR` / `ELECTRON_BUILDER_BINARIES_MIRROR` 指向 npmmirror 后
  命中本地缓存。portable 的第二次 7z 压缩较慢，单独跑 `--win portable` 完成。
- Release 作为 Latest 发布后，v0.2.2 及更早客户端因 Latest Release 停在 v0.2.0，
  仍会显示「已是最新」，需要手动安装一次；从 v0.3.0 起自动更新恢复。

## 2026-12-14 · 全工作区搜索 + 文件树整理

- 承接云端任务「内置题库快速迭代成品」中因配额中断的 UI 轮：那份草稿基于另一条代码线
  （tokens.css、85 个 Lucide 图标），本轮没有照搬，而是把它的主进程能力移植到本地
  v0.3.0 结构上，并按现有样式补完界面。
- 主进程：
  - `core/workspace-rules.ts`：文件树与搜索共用同一套忽略规则（`node_modules`/`.git`/
    `out`/`release`…、隐藏项、最大深度 8），两边结果永远一致；
  - `core/file-text.ts`：UTF-8 严格解码，NUL 或非法字节直接判二进制跳过；
  - `core/search.ts`：纯字面量搜索（不做正则，避免 ReDoS），支持 smart case 与整词；
    结果上限 2000 处 / 200 文件 / 单文件 200 处 / 扫描 2 万文件 / 8MB 文件 / 3s 预算，
    被截断会如实上报；列号按 UTF-16、预览行裁 240 字符，CRLF / BOM / emoji 都不会串位；
  - `core/file-ops.ts`：文件名校验（Windows 禁用字符、con/nul 等保留名、255 字节、结尾点）、
    `wx` 独占创建、改名不覆盖、拒绝符号链接与根目录、删除只走 `shell.trashItem`；
  - `ipc/search.ts` 与 `ipc/workspace.ts` 新增通道：`search:run`、`workspace:create`、
    `workspace:rename`、`workspace:trash`、`workspace:reveal`，全部沿用根目录边界校验。
- 渲染进程：
  - 自绘一套文件类型图标（C++ / 头文件 / Python / Markdown / JSON / 图片 / 脚本 / 配置 /
    文件夹），暗色与亮色主题各一套配色，标签页与文件树共用；
  - 新侧栏「搜索」页：输入框 + Aa / 整词开关，结果显示「N 处匹配 · N 个文件 · N ms」，
    按文件分组、关键字高亮，点结果打开文件并定位到行；用序号丢弃过期响应；
  - 文件树右键菜单：新建文件 / 新建文件夹（点目录建在里面，点空白建在根）、重命名、
    删除（回收站）、在资源管理器中显示；`EntryPrompt` 弹窗内联校验错误；
  - 改名会同步迁移已打开文档、标签、活动标签与恢复光标；删除前若有脏标签会先确认，
    删完关闭受影响标签并刷新树；
  - 侧栏三个页签 + 图标化「打开」按钮，窄宽度下页签区可横向滚动，不再被挤掉。
- 移植时修掉草稿里的三处真问题：
  - `text.indexOf(10)` 找的是字符 "10" 而不是换行，行号/预览全部错位；
  - smart case 折叠时把字符码拼进字符串，大写字母之后的关键字再也搜不到；
  - 每个文件按满额上限发结果，跨文件累计会超出总上限（26 > 25）。
- 验证：
  - `npm run typecheck` 0 error；`npm test` 127 passed / 7 skipped，新增 search 19 项、
    file-ops 全套（含 `kind` 非法值、重名、保留名、符号链接拒绝）；
  - `npm run build` 通过；`node scripts/smoke.mjs` PASSED，新增搜索/右键步骤：
    搜 `twoSum` 得 3 处、点结果跳到第 6 行、右键菜单渲染，截图 `out/smoke-search.png`、
    `out/smoke-tree-menu.png`。

## 2026-12-14 · v0.3.1 发布

- 版本号 0.3.0 → 0.3.1（package.json 与 lock 同步），README / SECURITY / 发版说明一并更新。
- 本地出包（Windows x64，Node 24.22.1，electron-builder 26.18.0，未签名）：
  - `Algo-Studio-0.3.1-x64.exe` 222,345,010 B，
    SHA256 `0c602e333139942765727739d2001085a1f8a1c8d69684d1c18668a4481c827b`；
  - `Algo-Studio-0.3.1-portable.exe` 176,592,742 B，
    SHA256 `e30da010052410e318ce0ebcbb26db76061491dbbcdf439153ca1a5b02768a93`；
  - `latest.yml` 与 `SHA256SUMS.txt` 由 `scripts/make-release-metadata.mjs` 重新生成，
    latest.yml 中的 sha512 与安装器实算值一致。
- 校验：
  - `release/win-unpacked/Algo Studio.exe` 的 ProductVersion 为 0.3.1.0；
  - 用 7-Zip 直接列安装器与便携版：`resources/app.asar`、`resources/app-update.yml`
    （provider=github，hhxpoint/algo-studio）以及 mingw64 / python / clangd / pyright
    四个工具链标记都在包内；
  - portable 首次打包被 10 分钟的后台时限中断，改用更长时限重跑成功，安装器未受影响。
- 发布：打 `v0.3.1` tag 并推送，Release 挂安装器、便携版、latest.yml、blockmap 与
  SHA256SUMS.txt，并标记为 Latest；安装包未签名，SmartScreen 提示按 SECURITY.md 处理。
- 上传踩坑：200MB 级资产走 Clash 代理反复 EOF（连 Release 草稿清理也断），
  改为直连 GitHub，用 `curl --http1.1` + 按名称查重/重试逐个上传；发布后用
  GitHub 资产的 sha256 digest 复核，与 SHA256SUMS.txt 完全一致。

## 2026-12-16 · 视觉改版：暖色柔和「纸与灯」

- 目标与方向：用户偏好暖色调、柔和、按钮有纵深、窗格圆角、高雅质感，按 10 分标准
  重做视觉系统；功能、快捷键与冒烟选择器保持不变。
- 主题（themes.ts）：
  - 5 套全部换成暖色柔和调：暖夜（默认，深烘咖啡 + 蜂蜜琥珀）、摩卡（燕麦拿铁）、
    雾松（墨绿灰 + 鼠尾草）、玫瑰暮色（深梅子 + 暖粉）、晨光（暖象牙纸 + 陶土）；
  - 调色板新增 `canvas` 层（窗格之间的底色），窗口底色、原生标题栏 overlay、状态栏都跟随它；
  - 8 个暖色强调色（琥珀 / 蜂蜜 / 焦糖 / 陶土 / 珊瑚 / 玫瑰 / 鼠尾草 / 梅子）；
  - Monaco 的启动兜底主题同步暖色，启动瞬间不再闪冷色。
- 样式（global.css 重写）：
  - canvas 上浮着圆角卡片：侧栏与编辑主卡 16px 圆角，运行面板是主卡里的内嵌 14px 卡片，
    细边 + 顶部内高光 + 柔和投影分层；
  - 按钮实体感：运行 / 顶栏运行 / 搜索等主要按钮用渐变 + 顶部内高光 + 底部内阴影 + 彩色投影，
    悬停上浮 1px、按下回弹；ghost 按钮保留轻量反馈；
  - 顶栏加品牌标（A 字几何标 + 字标），文件名用细竖线分隔；
  - 标签与侧栏页签改为琥珀柔和药丸；输入/输出/搜索框做内阴影凹槽 + 焦点光环；
  - 状态栏修掉按钮默认灰底（button 基础样式背景透明），状态徽标加 LED 小点；
    弹层统一毛玻璃遮罩 + pop-in，菜单与对话框 12–16px 圆角；
  - 运行面板：运行按钮带播放图标 / 运行中 spinner，「期望输出」提示降级为浅色小字。
- 冒烟稳健性（修掉隐藏窗口的渲染坑）：
  - 截图里侧签高亮停在上一项：排查确认隐藏窗口下 Chromium 不推进 CSS transition，
    计算样式停在过渡起点；
  - 仅在冒烟环境 insertCSS 关闭 transition（保留 animation 保证出帧），
    冒烟窗口 backgroundThrottling=false，watchdog 120s → 180s；CDP 截图 0 次回退
    （此前偶发 15s 超时）；
  - 新增断言：搜索面板的侧签高亮必须是「搜索」。
- 验证：typecheck 0 error；npm test 127 passed / 7 skipped；build 通过；smoke PASSED。
  冒烟截图刷新到 out/，并更新 docs/screenshot-*.png 与 README。
- 改动只进入 main，尚未打 tag / 发版。

## 2026-12-16 · 调试：内置 gdb（C++）与 Python trace 调试

- 目标：给「运行 → 看结果」再加一层「看过程」：行断点、单步、变量，开箱即用不配环境。
- 内置 gdb（C++）：
  - 从 MSYS2 mingw64 仓库（清华/中科大镜像）取 gdb 18.1 及运行所需 18 个 DLL，
    只保留 gdb.exe + DLL，共 25MB，放进 vendor/toolchains/gdb；
  - libpython3.14.dll 依赖的 api-ms-win-core-path-l1-1-0.dll 在部分精简 Windows 上缺失，
    项目自带一个 4KB 转发垫片（scripts/assets，转发到 kernelbase 的 PathCch*）；
  - fetch-toolchains.mjs 新增 fetchGdb：固化每个包的 sha256，用 Windows 自带 bsdtar 解 zst，
    只抽需要的文件；两个镜像互为兜底；已实测从零重建通过。
- 调试核心（src/main/core/debug，不依赖 electron，可直接单测）：
  - py-harness.ts + python-session.ts：Python 用 sys.settrace 自己实现断点 / 单步 / 进入 /
    跳出；调试命令走独立的本地 TCP JSON 行协议，用户程序照常吃 stdin / 写 stdout，
    不和 pdb 抢输入；无断点时停在第 1 行（entry）；
  - gdb-mi.ts + gdb-session.ts：自写最小 MI 解析器；g++ `-g -O0` 编译到带哈希的 debug exe；
    `run < stdin.txt` 喂输入；断点增删、下一步 / 进入 / 跳出、变量（--simple-values +
    复合类型求值兜底）、退出码都走通；gdb 内嵌 Python 的启动噪音忽略；
  - service.ts：全局单会话，快照广播（输出 60ms 节流，上限 512KB），编译失败与缺 gdb
    都给出可读错误；普通运行与调试互斥，runner:run 前会自动停掉调试；
  - ipc/debug.ts + preload + shared/debug.ts：debug:state / start / command /
    set-breakpoints / stop 与 debug:state 推送，文件必须在工作区内。
- 界面：
  - 编辑器开启 glyph margin：点行号左侧切换断点（红点装饰），暂停时高亮当前行并居中；
  - 运行面板新增「调试」按钮（F5），调试中显示 继续 / 下一步 / 进入 / 跳出 / 停止、
    状态药丸（已暂停 · 第 N 行 / 调试结束 · 退出码）、变量面板；输入框就是调试时的标准输入；
  - 快捷键 F5 继续 / Shift+F5 停止 / F10 下一步 / F11 进入；命令面板新增调试与停止调试；
  - 新增 bug / stop / step-* 图标；修了一个大小写坑：Monaco 的 model.uri.fsPath 会改盘符
    大小写，断点与高亮改用 tab.path 做 key。
- 验证：
  - 新增 service.test.ts 5 项真实子进程集成测试：Python 断点→变量→单步→继续结束、
    入口暂停、语法错误；C++（gdb）断点→变量→单步→继续结束、main 入口暂停；
  - 全套 `npm test`：15 个测试文件，132 passed / 7 skipped；
  - 冒烟新增「调试」步骤：设断点 → 点调试 → 断言停在第 2 行且变量 a=3 b=4 →
    截图 smoke-debug.png（断点圆点 + 执行行高亮 + 变量面板）→ 下一步到第 3 行 s=7 →
    继续后退出码 0、输出 7 → 关闭面板恢复；PASSED；
  - README 增加调试章节、gdb 内置说明与截图 docs/screenshot-debug.png。
- 改动只进入 main，尚未打 tag / 发版（暖色视觉改版也还在 main 上等一起发）。

## 2026-12-16 · v0.4.0 发布（暖色视觉 + 调试）

- 版本号 0.3.1 → 0.4.0（package.json 与 lock 同步）；README（状态、截图、调试章节、工具链）、
  SECURITY（哈希表）、发版说明 docs/releases/v0.4.0.md 一并更新。
- 本地出包（Windows x64，Node 24.22.1，electron-builder 26.18.0，未签名）：
  - `Algo-Studio-0.4.0-x64.exe` 230,868,529 B，
    SHA256 `4217fb38a7702e3eb046ad1e4e0d5e6a3abba9c7a0f701a9b5e561f039e39888`；
  - `Algo-Studio-0.4.0-portable.exe` 184,364,037 B，
    SHA256 `7465f85e21e64096e013a9419f1b6495151e8afeb33a95ccd2e3776978bec230`；
  - latest.yml 与 SHA256SUMS.txt 由 make-release-metadata.mjs 重新生成；
  安装版比 v0.3.1 大约 8.5MB，增量来自内置的 gdb 与运行库。
- 校验：
  - win-unpacked 中 `Algo Studio.exe` ProductVersion 为 0.4.0.0；
  - 7-Zip 列安装器：`resources/app.asar`、`resources/app-update.yml`、gdb.exe / libpython /
    libgcc 等 gdb 运行库、api-ms-win-core-path 垫片，以及 mingw64 / python / clangd / pyright 全在包内。
- 发布：打 v0.4.0 tag 并推送；Release 走「先建草稿 → 直连 curl 逐个传大资产 →
  核对 digest → 发布为 Latest」，主安装包、便携版、latest.yml、blockmap、SHA256SUMS 五个资产。

## 2026-12-16 · 统一设置面板 + 本机升级到 v0.4.0

- 本机升级：用 v0.4.0 安装包静默覆盖安装（NSIS /S），本机从 0.2.2 直升 0.4.0；
  安装后 exe 0.4.0.0、注册表 0.4.0、resources/toolchains 含 gdb 与全套工具链，
  用户数据不受影响——顺带完成了安装包的真机安装验证。
- 统一设置面板（`Ctrl+,` / 状态栏「设置」/ 命令面板）：
  - 左侧分类：外观 / 编辑器 / 语言服务 / 同步 / 更新 / 快捷键；
  - 外观：原主题面板内容迁入（ThemeSettings），主题卡片、强调色、布局恢复交互不变；
  - 编辑器（新）：字号（11–24 步进）、Tab 宽度（2/4/8）、自动换行、小地图、连字，
    改动立即落到 Monaco（行高随字号按 1.7 倍缩放），持久化在 localStorage
    （`algo.editor.v1`），启动时按设置创建编辑器；
  - 语言服务 / 同步 / 更新：状态一览 + 一键打开对应面板；快捷键页列出常用快捷键；
  - 旧 ThemePanel 删除，状态栏入口从「外观」改为「设置」。
- settingsStore（zustand + localStorage）：默认 14 / 4 / 关换行 / 开小地图 / 开连字；
  字号钳制 11–24、Tab 白名单、坏 JSON 兜底；新增 3 项单测（持久化 / 钳制 / 恢复默认）。
- 冒烟更新：设置面板打开（5 张主题卡）→ 亮色主题与 Monaco 底色 → 自定义强调色 →
  编辑器页字号 16 → Monaco computed 16px → 恢复默认 14px（注意：字号要看
  `.monaco-editor .view-lines` 的 computed style，根节点只会看到继承的 13px）→
  回外观页恢复默认主题 → 关闭面板。全套 `npm test`：16 个文件，135 passed / 7 skipped。
- 状态：改动在 main，尚未发版（v0.4.1 候选）。

## 2026-12-16 · 视觉精修：Claude 式安静质感

- 对照用户反馈把整体审美再收紧一层：去掉彩色光晕与浮夸渐变，靠暖纸底色、
  发丝线与克制的投影做层次。
- 材质：
  - 主按钮（运行 / 顶栏运行 / 搜索）改为安静的实色 + 1px 暗描边，悬停轻微提亮、
    按下微降，不再上浮发光；
  - 主题卡 / 页签 / 侧签 / 设置分类的选中态统一为「淡色底 + 内描边」，去掉外投影；
  - 开关、状态点、Toast、分割线提示全部去掉 glow；卡片阴影从大面积柔光收敛为
    1px 贴地影 + 低强度环境影；
  - 应用背景去掉径向渐变光晕，回归平整暖底。
- 字体：
  - 新增 `--font-serif`（Georgia / Palatino），标题栏品牌字与编辑器空态大标题改用衬线，
    空态去掉渐变文字，改为安静的暖墨色；
- 晨光主题按 Claude 的暖米纸重调：canvas `#f0ebe1`、编辑纸面 `#faf7f0`、
  强调色改为陶土 `#bd5d3a`，文本/边框整套换成低饱和暖灰；
- 冒烟同步：亮色主题 Monaco 底色断言更新为 rgb(250, 247, 240)；全套 PASSED。
- 截图全部刷新（docs/screenshot-*.png）。

## 2026-12-16 · v0.4.1 发布（设置与精修）

- 版本号 0.4.0 → 0.4.1；README 状态、SECURITY 哈希表、发版说明 docs/releases/v0.4.1.md 同步。
- 本地出包（Windows x64，未签名）：
  - `Algo-Studio-0.4.1-x64.exe` 230,676,704 B，
    SHA256 `5403d608981ec702f1c3562a22c486a34eac1b932dee9f4bd25777adadf903c6`；
  - `Algo-Studio-0.4.1-portable.exe` 184,171,679 B，
    SHA256 `6aecebee0fee0b88d09ff053fa9d8d881a9122aeaf555bde9992a7da24d49871`；
  - latest.yml / SHA256SUMS.txt 重算；7-Zip 核对安装器内 app-update.yml、app.asar、
    gdb 运行库与全套工具链；win-unpacked ProductVersion 0.4.1.0。
- 发布：tag v0.4.1；Release 草稿 → 直连逐个上传 5 资产 → digest 复核 → 发布为 Latest。
- 本机：v0.4.0 静默覆盖升级到 v0.4.1（NSIS /S），升级后核验 exe 版本与工具链。

## 2026-12-31 · v0.4.2 候选：修两个编辑器缺陷，补全动效

- 起因：为介绍视频录制真实操作时，发现两个一直存在、冒烟没覆盖到的缺陷。
- 缺陷一：焦点在代码里按 `Ctrl+Enter` 不运行，反而在下方插入空行。
  - 根因：Monaco 默认把它绑成「下方插入一行」并截停事件，窗口级快捷键收不到。
  - 修复：在编辑器层用 `addCommand` 接管，转给同一个 `runActive`。
- 缺陷二：补全列表只有图标、文字不可见。
  - 根因：外壳样式用了裸类名 `.main` / `.body`，漏进 Monaco 补全行内部的同名元素。
  - 修复：限定为 `.app > .body` 与 `.app > .body > .main`。第一次只写 `.body > .main` 仍会命中，被新冒烟断言拦下。
- 命令面板：命中字符高亮、选中项滚动跟随、输入法组字期间不抢回车；循环选择以实际显示的 60 条为界。
- 动效：面板遮罩、运行面板、判题结论补入场反馈；新增 `prefers-reduced-motion` 支持。
- 冒烟新增两条断言：编辑器内通用类名不受外壳样式影响；编辑器内 `Ctrl+Enter` 能打开运行面板且代码不变。
- 验证：类型检查 0 error；16 个测试文件，139 通过 / 7 跳过；冒烟 PASSED。
- 从 PR #2 单独摘入两个修复（提交信息里注明了来源）：
  - 「创建题解文件」不再覆盖已经写好的题解，只补缺的文件；
  - 力扣题面能打开了：界面此前把题号传给了只认 slug 的接口。
  - 在真实窗口里连真实力扣接口走通：搜「两数之和」→ 题面与 3 个样例 → 创建题解 → 改写后再次创建，内容保留。
- PR #2 的其余部分（导航拦截、IPC 校验、关窗守卫、运行器加固等）没有进这个版本：它基于 v0.3 时期的代码，
  与之后新增的调试、搜索、文件操作有 6 个文件冲突，需要逐个接上校验后单独发布。
- 摘入后重跑：类型检查 0 error，冒烟 PASSED。全量单测有一次 2 项 C++ 用例失败（编译与 gdb，当时可用内存约 600MB），
  单独重跑两次均 11/11 通过；以 CI 结果为准。

## 2027-01-02 · v0.4.2 发布

- PR #5 合并进 main（`dddb321`），CI 通过后从该提交出包，Windows x64，未签名：
  - `Algo-Studio-0.4.2-x64.exe` 230,884,330 B，SHA256 `32e95fb8fb594e1d932ade148309d2b2c920f7d19948157998120cc992b0caa5`；
  - `Algo-Studio-0.4.2-portable.exe` 184,360,734 B，SHA256 `6766bf8d3d035cc3bb20793520834917c0319629c033f50d60aca62ed77cb70d`。
- 出包踩坑：
  - `npm run dist` 卡在 Electron 缓存解压之后，CPU 近乎为 0。改为 `-c.electronDist=node_modules/electron/dist`
    加全新输出目录后正常。
  - 分步打包（`--dir` 再 `--prepackaged`）会漏掉 `resources/app-update.yml`，装上后将收不到后续更新；
    还会多带一个 `default_app.asar`。发布前用 7-Zip 列包发现，补齐后重打。**以后每次发版都要核对这个文件在包里。**
- 打包产物冒烟（win-unpacked，内置工具链）：版本 0.4.2；编辑器内 `Ctrl+Enter` 运行并判 AC；补全文字可见。
- 没有验证：真机上从 v0.4.1 自动更新到 v0.4.2 的全过程、便携版启动。
