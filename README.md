# Algo Studio

**本地优先的算法刷题客户端。** 题面直连洛谷 / 力扣，本地编译运行，VSCode 级的编辑手感，写完的代码自动沉到 GitHub。

[![CI](https://github.com/hhxpoint/algo-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/hhxpoint/algo-studio/actions/workflows/ci.yml)
![status](https://img.shields.io/badge/status-v0.4.1-2f6feb)
![license](https://img.shields.io/badge/license-MIT-green)

![Algo Studio](docs/screenshot-oj.png)

<details>
<summary>编译运行与样例判题（M2）</summary>

![运行面板](docs/screenshot-run.png)

</details>

<details>
<summary>编辑与标签（M1）</summary>

![编辑界面](docs/screenshot-m1.png)

</details>

<details>
<summary>命令面板（Ctrl+Shift+P）</summary>

![命令面板](docs/screenshot-palette.png)

</details>

<details>
<summary>语言服务（clangd）</summary>

![语言服务](docs/screenshot-lsp.png)

</details>

<details>
<summary>全工作区搜索（Ctrl+Shift+F）</summary>

![搜索](docs/screenshot-search.png)

</details>

<details>
<summary>调试：断点、变量与单步（F5）</summary>

![调试](docs/screenshot-debug.png)

</details>

> 状态：**v0.4.1「设置与精修」已发布**。统一设置面板（`Ctrl+,`）：外观 / 编辑器 /
> 语言服务 / 同步 / 更新 / 快捷键一站直达，编辑器字号、Tab 宽度、自动换行、小地图、
> 连字即改即生效；整体审美收紧为 Claude 式安静质感——实色按钮、发丝线层次、衬线品牌字，
> 晨光主题重调为暖米纸 + 陶土。v0.4.0 的暖色改版与内置 C++ / Python 调试全部保留。

## 它要解决什么

刷一道题，通常要开三个东西：浏览器里的题面、一个编辑器、一个终端。题面看完就关，代码散在桌面，第二天想复习找不到。

Algo Studio 把这一串收进一个窗口：

- 左边题库，中间题面，右边代码，编译结果和样例对比在同屏
- 文件树、编辑器、运行面板都能拖动调整；5 套暖色主题和可自定义的强调色
- `Ctrl+Shift+F` 全工作区搜索：点结果直接跳到行；文件树右键新建、重命名、移到回收站
- 内置 C++ / Python 调试：点行号左侧设断点，`F5` 继续、`F10` 下一步、`F11` 单步进入，实时看变量
- 每题一个目录，题面、代码、元信息、通过状态一起落盘
- 后台定时 commit + push 到你的 GitHub，换台电脑接着刷
- **不依赖任何自建服务器**：只有拉题面、同步 GitHub 时才联网；语言服务由本机安装的 clangd / pyright 提供

## 设计原则

1. **零服务器** —— 没有后端要维护，也没有中间人看得到你的代码
2. **本地优先** —— 断网能完整刷题；同步失败进重试队列，联网自动补推
3. **结构防冲突** —— 多人共用一个仓库时，各人写各自目录，索引 append-only，不做合并博弈
4. **开箱即用** —— 不用装 git、不用配环境变量
5. **零 native 模块（v1）** —— 换来的是一句 `npm ci` 在任何机器都能过，CI 不需要 VS 工具链

## 技术栈

| 层 | 选型 | 理由 |
|---|---|---|
| 壳 | Electron 41 | 与 VSCode 同源，Monaco / LSP / 终端都有成熟路径 |
| UI | React 19 + TypeScript + Vite（electron-vite） | |
| 编辑器 | Monaco Editor（本地打包，禁 CDN） | VSCode 的编辑器内核 |
| 编译执行 | `child_process` + 进程树强杀 + 超时 / 内存上限 | 防误伤足够，不需要内核级沙箱 |
| Git | GitHub REST API（不用本地 git） | 国内网络下比 git 协议更稳，也不需要用户装 git |
| 凭据 | Electron `safeStorage`（Windows DPAPI） | token 不落明文 |
| 语言服务 | 自研 LSP 客户端（JSON-RPC over stdio）+ clangd / pyright | 不绑定 monaco-languageclient 版本，按需启动 |
| 更新 | electron-updater（GitHub Releases） | 检查和下载都由用户确认，不静默占带宽 |

## 安装

从 [Releases](https://github.com/hhxpoint/algo-studio/releases) 下载：

- `Algo-Studio-0.3.0-x64.exe` —— 安装版（可选目录、建快捷方式）
- `Algo-Studio-0.3.0-portable.exe` —— 免安装版，拷走就能用

> 自动更新从 v0.2.0 起可用；本地 v0.2.2 会显示「已是最新」，需要手动安装一次 v0.3.0，
> 之后的新版本才会由客户端自动推送。
> 目前没有代码签名证书，Windows 首次运行会弹 SmartScreen「已保护你的电脑」，点「更多信息 → 仍要运行」即可。

打包细节见 [docs/RELEASE.md](docs/RELEASE.md)。

## 安全与校验

v0.3.0 的安装包**没有代码签名**，SmartScreen 会显示「未知发布者」/「Windows 已保护你的电脑」，
这是未签名程序的预期行为，不等于检测到病毒。每个 Release 都附带 `SHA256SUMS.txt`：

```powershell
Get-FileHash .\Algo-Studio-0.3.0-x64.exe -Algorithm SHA256
```

把结果与 Release 里的校验和对照；GitHub 资产详情里的服务器端 digest 也应一致。
校验和保证文件完整，但只有代码签名才能证明发布者身份。当前哈希、误报处理与签名路线见
[docs/SECURITY.md](docs/SECURITY.md)。

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [@hhxpoint](https://github.com/hhxpoint)
- Approvers: [@hhxpoint](https://github.com/hhxpoint)（仓库所有者；每次签名请求人工批准）
- 发布流程：只对 `v*` tag 在 GitHub-hosted runner 上构建，签名请求由 Approver 手动批准。
- 维护者必须为 GitHub 与 SignPath 账号启用 MFA；提交和审阅职责见 [CODEOWNERS](.github/CODEOWNERS)。
- 隐私说明：[docs/PRIVACY.md](docs/PRIVACY.md)。

签名范围、申请步骤和验证方式见 [docs/CODE_SIGNING.md](docs/CODE_SIGNING.md)。

## 开箱即用（v0.2.1 起）

安装包内置：

- **C++**：w64devkit GCC（g++，含标准库头文件；`-static-libstdc++` 静态运行库，不依赖系统 DLL）；
- **Python**：Python 3.12 embeddable；
- **clangd 23.1** 与 **pyright**：语言服务也内置，打开文件即用；
- **gdb 18.1**：C++ 调试器内置（来自 MSYS2 mingw64，含运行所需 DLL），按 `F5` 就能开调；
- **Java / Rust**：暂未内置，需要本机装 JDK / rustup；运行面板会显示提示。

系统里已经装的工具链仍然可用；应用优先用内置版本，避免 PATH 和版本差异。

## 流畅性（v0.3.0）

这一版把「能跑」推到「像 VSCode 一样顺手」，重点不在加功能，而在去掉每次按键/每次运行里的浪费：

- **打字不进 React 状态**：正文放在非响应式文档表与 Monaco 模型里，zustand 只保存
  标签路径、名称和脏标记；只有「脏 → 干净」翻转时才唤醒 React。光标位置也拆成独立 store，
  状态栏那一小块自己重渲染。
- **C++ 编译缓存**：以「源码 SHA-1 + 编译器 + 编译参数」为键复用可执行文件；
  源码没改时直接运行，编译耗时 0ms。产物先写临时文件再原子改名，编译失败不会留下半成品。
- **编译数据库增量维护**：`compile_commands.json` 落盘缓存，启动先读缓存、后台再校对；
  新文件只追加一条记录，写入串行化并原子替换，避免 clangd 读到半个 JSON。
- **启动并行化**：窗口创建与文件树扫描同时开始，目录授权先于扫描完成，不再等整棵树。
- **文件树自动刷新**：递归监听工作区，350ms 去抖后通知渲染进程；git pull、脚本生成、
  题库建题都会自动出现在树里，题库创建后还会直接打开生成的代码骨架。
- **保留 VSCode 的编辑手感**：平滑滚动、光标平滑动画、粘性滚动、括号引导线、
  多光标、行内补全、`Ctrl+P` 快速打开与 `Ctrl+Shift+P` 命令面板。

## 设置

状态栏「设置」、`Ctrl+,` 或命令面板打开统一设置面板：

![设置](docs/screenshot-settings.png)

- **外观**：5 套暖色主题、强调色、分栏布局恢复；整体是暖色「纸与灯」质感——
  圆角卡片窗格、带纵深的按钮与柔和投影，界面和 Monaco 高亮同步换色；
- **编辑器**：字号（11–24）、Tab 宽度（2/4/8）、自动换行、小地图、连字，改动立即生效并记住；
- **语言服务**：clangd / pyright 状态一览，一键打开详细设置；
- **同步**：GitHub 同步状态与面板入口；
- **更新**：当前版本与检查更新；
- **快捷键**：常用快捷键一览，边用边查。

## 调试（C++ / Python）

安装包里同时内置了 gdb（C++）和 Python 调试脚本，不用另装调试器：

- 在编辑器行号左侧点一下设置断点（红点），再点运行面板的「调试」或按 `F5`；
- 暂停后运行面板显示当前行、所在函数和变量列表，编辑器高亮当前执行行；
- 快捷键：`F5` 继续、`F10` 下一步（跳过函数调用）、`F11` 单步进入、`Shift+F5` 停止；
- 输入框里的内容就是程序的标准输入，输出和报错照常显示在输出区；
- Python 用 `sys.settrace` 实现（调试协议走独立本地连接，不占程序的标准输入）；
  C++ 用 gdb 的 MI 接口（`-g -O0` 编译，断点改完立即生效）；
- 调试前会自动保存当前文件；普通「运行」和「调试」互斥，切换时会自动停掉旧的会话。

## 语言服务

C++ 和 Python 的补全、悬停、诊断、F12 / Ctrl+Click 跳转都走本地语言服务器：

- **内置**：安装包自带 clangd 23.1 与 pyright，打开文件即用；
- **系统兜底**：应用会依次从「语言服务面板里的路径 → 环境变量 → PATH → 常见安装位置」
  查找本机的 clangd / pyright，找不到才提示手动指定；
- C++ 的编译数据库会缓存到 `userData/lsp`，启动时先读缓存，再在后台增量校对，
  不再每次开窗都全量扫描；新建文件直接追加一条 `-fsyntax-only` 命令；
- 语言服务器是本机进程，不经过任何服务器；定义跳转会过滤工作区外的系统头文件。

实现细节见 [docs/LSP.md](docs/LSP.md)。

## 开发

需要 Node ≥ 20。

```bash
npm install
npm run fetch:toolchains   # 首次下载内置 GCC/Python/clangd/pyright/gdb
npm run dev        # 开发模式（HMR）
npm test           # 单元测试 + 子进程集成测试（不联网）
npm run verify     # 类型检查 + 单测 + 构建 + 冒烟截图，提交前跑这个
```

要验真接口（会真的来一次力扣 / 洛谷请求，CI 上跳过）：

```bash
# PowerShell
$env:ALGO_LIVE_OJ='1'; npx vitest run src/main/core/oj/live.test.ts
# bash
ALGO_LIVE_OJ=1 npx vitest run src/main/core/oj/live.test.ts
```

要验真实语言服务（需要本机装好 clangd / pyright）：

```bash
ALGO_LIVE_LSP=1 ALGO_CLANGD_PATH="C:/path/to/clangd.exe" npx vitest run src/main/core/lsp/live.test.ts
ALGO_LIVE_LSP=1 ALGO_PYRIGHT_PATH="C:/path/to/pyright-langserver.cmd" npx vitest run src/main/core/lsp/live-python.test.ts
```

`npm run verify` 会真正启动一次构建产物、截多张图到 `out/`，**渲染进程只要抛一个 console.error 就算失败**。这样"能构建"和"能打开"不再混淆。

国内网络可以给 Electron 二进制加个镜像（写进你自己的 `.npmrc`，不要提交）：

```ini
electron_mirror=https://npmmirror.com/mirrors/electron/
```

## 路线图

- [x] **M0 骨架** —— 开窗、开目录、文件树、编辑、保存、路径越界校验、冒烟测试、CI
- [x] **M1 编辑体验** —— 多标签 / 命令面板 / 快速打开 / 现场恢复；组合输入已自动化验收，候选框位置仍需实机看一眼
- [x] **M2 编译运行** —— 工具链探测、编译任务、样例判题（AC/WA/TLE/RE/CE）、超时杀进程树、WA 定位到行
- [x] **M3 题库** —— 力扣搜题 / 题面 / 样例 / 代码骨架；洛谷按题号拉题（`lentille-context` 解析）；一键生成题解目录
- [x] **M4 同步** —— GitHub REST API 建 commit（不走 git 协议）、按 blob 哈希增量、增删改都已验、定时器 + 状态栏
- [x] **M5 语言智能** —— 竞赛片段补全 + clangd / pyright（补全、悬停、诊断、F12 / Ctrl+Click 跳转）
- [x] **M6 分发** —— electron-builder 出 NSIS 安装包 + 免安装版；electron-updater 自动检查/下载/安装
- [x] **M7 外观** —— 可拖拽分栏、布局记忆、5 套主题、强调色与 Monaco 联动
- [x] **M8 丝滑** —— 逐键零整树重渲染、编译器缓存、编译数据库缓存与增量、启动并行、文件树监听
- [x] **M9 搜索与整理** —— 全工作区搜索（smart case / 整词 / 有界扫描）、结果跳转到行；文件树右键新建 / 重命名 / 回收站删除
- [x] **M10 调试** —— 内置 gdb（C++）与 Python trace 调试：行断点、继续 / 下一步 / 进入 / 跳出、变量面板、F5 系列快捷键
- [x] **M11 设置** —— 统一设置面板（外观 / 编辑器 / 语言服务 / 同步 / 更新 / 快捷键），编辑器字号、Tab 宽度、换行、小地图、连字即时生效并记住

## 已知限制

- 当前只出 Windows x64，安装包没有代码签名。
- v0.3.0 安装包因为内置 GCC/Python/clangd/pyright 会明显变大。
- 自动更新只对安装版启用；免安装版请下载新版本覆盖。
- Java / Rust 仍需本机安装；C++/Python 与它们的语言服务已内置。
- 运行面板是样例判题，不是交互式终端；需要边跑边输入的程序暂不支持。
- 中文输入法的组合输入已有自动化回归，候选框在系统输入法下的实际位置仍需实机确认。
- 文件树监听依赖系统 `fs.watch`；网络盘等不支持递归监听的目录会退化为手动刷新。
- 调试一次只针对当前打开的单个文件，支持 C++ 与 Python；Java / Rust 暂不支持调试。
- 程序运行期间新加的断点会在下次启动调试时生效，暂停时修改则立即同步。
- 编译缓存按源码内容复用；改编译参数会自然失效。旧缓存位于用户数据目录的
  `build` 子目录，需要时可直接清空。

## 关于题库接口

题面来自各平台**公开可访问**的页面与接口，仅供个人学习使用，低频访问、不做批量抓取。接口随时可能变更或失效，产品对每一种失效都保留"手动粘贴题面"的兜底路径。相关权利归各平台所有。

<!-- project-chart:start -->

## Project Composition

<a href="assets/project-composition.svg"><img src="assets/project-composition.svg" alt="File type composition of hhxpoint/algo-studio" width="100%"></a>

<sub>135 files by type · snapshot 2026-12-14</sub>
<!-- project-chart:end -->

## License

[MIT](LICENSE)

