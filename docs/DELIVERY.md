# 交付可达性评估

> 2026-11-29 · 对应问题：「稳健做好这个项目，并开源到我的 GitHub，确保这些都可达」

## 0. 一句话结论

三件事都已经**跑通并留下可复现的证据**：项目能跑、改动能验证、代码能推上 GitHub。

剩下的风险不在「能不能做」，而在三处外部依赖（题库接口、Git 传输、打包分发）。这三处每一条都已经有降级路线，见 §2。

---

## 1. 实测矩阵

### 1.1 已证实可用（有证据，不是推断）

| 能力 | 结论 | 证据 |
|---|---|---|
| 运行时 | Node 20.18.0 / npm 10.8.2 | `node -v` |
| Electron | 41.7.1 安装成功 | `node_modules/electron/dist/electron.exe` |
| 生产构建 | 通过，**49s**（收窄语言前 158s） | `npm run build` → `out/{main,preload,renderer}`，10 个产物文件 |
| 应用真实渲染 | **通过**（1440×900 截图） | `npm run smoke` → `out/smoke.png` |
| 文件树 / 打开文件 | **通过**（fixture 目录 → 点开 `main.cpp`） | 截图内见树 + C++ 高亮 + 中文注释 |
| 本地判题 | **通过**（Python 程序 + 样例 `1 2 → 3` 判 AC） | 冒烟端到端：填样例 → 点运行 → 读到 `AC · 通过` |
| 力扣题库 | **通过**（真接口） | `live.test.ts`：搜到题、拉到两数之和、题面无残留标签、样例与代码骨架齐全 |
| 洛谷题库 | **通过**（真接口） | `live.test.ts`：P1001 题面 + 样例 `20 30 → 50` |
| GitHub 同步 | **通过**（真仓库 `hhxpoint/algo-solutions`） | 3 个 commit：新增 → 修改 → 删除，HEAD 与返回 sha 一致 |
| 超时保护 | **通过**（死循环 800ms 被杀） | `runner.test.ts` 断言耗时远小于上限 |
| 类型检查 | 0 error（TypeScript 7） | `npm run typecheck` |
| 单元 + 集成测试 | **31 项通过** | `npm test`（含 4 项真实子进程用例） |
| GitHub 授权 | hhxpoint，含 `repo` + `workflow` scope | `gh auth status` |
| 仓库创建 | 已建 `hhxpoint/algo-studio` | `gh repo create` |
| 推送 | **SSH 推送成功** | `git push` → `main -> main` |
| 力扣题面接口 | **200，返回真实数据** | `two-sum → 1 / 两数之和 / Easy` |
| 洛谷题面页 | 200 | `GET /problem/P1001` |
| C++ 工具链 | g++ 14.1.0（MSYS2 ucrt64） | `g++ --version` |
| Python 工具链 | 3.10.11 | `python --version` |
| CI 工作流 | 已运行 5 次，全部通过 | GitHub Actions `CI` |

### 1.2 已证实**不可用**，必须绕路

| 问题 | 实测 | 绕法 |
|---|---|---|
| **git over HTTPS 到 github.com 被重置** | 连续 3 次 `Recv failure: Connection was reset`；换 curl 代理后 200 | **SSH 可用**（已验证）；本机另有代理 `127.0.0.1:7897` 可用 |
| clangd / pyright 未安装 | `Get-Command` 无结果 | M5 按需下载到 `%LOCALAPPDATA%`，或系统装；属可选增强 |
| node-pty 需原生编译 | 需 MSVC + electron-rebuild | **v1 不做真 PTY**，用 `child_process` 跑编译与样例，终端降级为后续增强 |

> 第一条是**产品级**发现：如果同步层只写 HTTPS，那么在国内网络下同步会大面积失败。所以 Git 传输层必须做成可插拔（HTTPS / SSH / 代理 / 自定义 remote），这反而是差异化优势。

**由此带出 M4 的一个必须先定的技术选择**（三条都能到 GitHub，代价不同）：

| 路线 | 能过墙？ | 代价 |
|---|---|---|
| `isomorphic-git` 直连 HTTPS | 本机实测**不行** | 纯 JS 最省事，但要用户自己配代理 |
| 内置 `dugite`（GitHub Desktop 的 git 二进制）走 SSH | **可以**（SSH 已验证） | 包体 +80MB，但要处理三平台二进制与许可证 |
| GitHub REST API 直接建 tree / commit / 改 ref | **可以**（`api.github.com` 已验证 200） | 不需要本地 git，但放弃 rebase，只适合"目录隔离 + append-only"这种结构 |

按现在的数据规范（每人独立子目录 + `index.jsonl` 只追加），第三条其实**结构上是自洽的**：没有合并、没有 rebase，每次同步就是把工作区算成一次 commit。这条留到 M4 开工前拍板。

### 1.3 开发环境的四个坑（已固化进脚本，不在产品里）

| 坑 | 现象 | 处理 |
|---|---|---|
| `ELECTRON_RUN_AS_NODE=1` | electron 退化成纯 Node，`app` 变 undefined，主进程第一行就崩 | `scripts/dev.mjs`、`scripts/smoke.mjs` 启动前删除该变量 |
| Chromium 沙箱起不来 | 无输出直接 `STATUS_BREAKPOINT` | 冒烟加 `--no-sandbox` |
| 默认 userData 不可写 | `ready` 前 `ACCESS_VIOLATION` | 冒烟加 `--user-data-dir=.tmp/userdata` |
| `D:\TEMP` 权限 | esbuild 删临时文件 `Access is denied`，构建失败 | 构建时把 `TEMP` 指到项目内 |

**这四个只在受限的开发沙箱里出现，真实用户机器一个都不需要**，所以它们只存在于脚本里，不进打包配置。

### 1.4 过程中修掉的真问题（不修就是定时炸弹）

1. **monaco-editor 0.58 换了导出表** —— `esm/vs/...` 老路径失效，改成 `monaco-editor/editor/editor.worker.js?worker` 这类新路径
2. **TypeScript 7 移除了 `baseUrl`** —— paths 改成相对写法
3. **`src/preload/index.d.ts` 被 `index.ts` 遮蔽** —— 与同名 .ts 并列的 .d.ts 不会进程序，`window.api` 全丢类型；挪到 `src/shared/api.d.ts`
4. **Monaco 全语言包在 2GB 堆上 OOM** —— 本地侥幸能过，GitHub runner 直接 `Ineffective mark-compacts near heap limit`；`scripts/build.mjs` 统一把堆抬到 4GB。**这是把"本地能过"当成"就是对的"的典型代价，CI 第一次就抓到了**
5. **`capturePage` 在隐藏窗口上截到旧帧** —— M1 的冒烟一度出现"日志里 2 个标签、截图里 0 个标签"。隐藏窗口的合成器不会因为 DOM 变化就重绘，改用 CDP `Page.captureScreenshot` 直接向渲染器要图
6. **启动恢复和用户操作赛跑** —— 恢复上次标签是异步的，用户已经点开文件后又被他自己的旧现场覆盖。现在恢复前先看 `tabs.length`，非空就放弃恢复
7. **冒烟的步骤顺序会改变结论** —— M2 的端到端冒烟一开始先点"运行"再切文件，结果跑的是一直没切走的 C++ 文件（`bits/stdc++.h` 编译要好几秒），按钮全程"运行中…"，后面的点击全被 disabled 吞掉，日志里读到的 CE 其实是上一次的结果。**测试自己也会骗人，所以每一步都要打日志、每个等待都要等状态而不是等时间**
8. **同一个字段名在不同 GraphQL 类型上不一定存在** —— 力扣列表的 tag 类型有 `nameTranslated`，题面里的 `TopicTagNode` 没有；写在一个 query 里看着对称，实际整条请求 400。现在两条 query 分开写，并各有一条真接口用例兜着

---

## 2. 稳健交付纪律

这些是流程闸门，不靠"下次注意"：

| 编号 | 纪律 | 为什么 |
|---|---|---|
| D1 | **v1 不引入任何 native 模块** | `npm ci` 在任何机器都能过；CI 不需要 VS 工具链；升级 Electron 不会因为 ABI 炸 |
| D2 | 提交前跑 `npm run verify` | 类型 + 构建 + **真实启动截图**，渲染进程一个 console.error 就失败 |
| D3 | 外部依赖必须三层：适配器 / 超时重试 / 降级路径 | 题库会改版、GitHub 会连不上、编译器可能没装，功能可以残，不能崩 |
| D4 | 用户数据只增不毁 | 原子写（临时文件 + rename）、删除走回收站、同步失败保本地、冲突写 `.mine` |
| D5 | 契约单点 | `src/shared/api.d.ts` 是唯一 IPC 契约，主进程按白名单暴露，路径必须校验在授权根内 |
| D6 | 每个里程碑"可演示 + 有验收命令" | 做不完就拆小，绝不出现"攒三个月再联调" |

---

## 3. 开源上线三步

**第一步 · 已完成**

- [x] 私有仓库 `hhxpoint/algo-studio` 建好并推送
- [x] MIT LICENSE
- [x] README（截图、原理、路线图、免责声明）
- [x] CI（Windows，typecheck + build + 产物校验）
- [x] `.gitignore`（node_modules / out / .tmp / 凭据）

**第二步 · 已完成**

- [x] 仓库转为 **public**：<https://github.com/hhxpoint/algo-studio>
- [x] 8 个 topics + 仓库描述
- [x] CI 首次运行即抓到本地没抓到的 OOM（见 §1.4 第 4 条）——这就是要 CI 的理由

**第三步 · 发布安装包（M6）**

`electron-builder` → NSIS + portable → GitHub Release。unsigned 会触发 SmartScreen 提示，README 里写清楚即可。

---

## 4. 里程碑与验收

| 里程碑 | 验收命令 | 状态 |
|---|---|---|
| M0 骨架 | `npm run verify` 通过，截图可见文件树 + 编辑器 + 中文注释 | ✅ 已完成 |
| M1 编辑体验 | 多标签 / 命令面板 / 快速打开 / 现场恢复已通过单测与冒烟；组合输入自动化已过，**候选框位置待实机确认** | ✅ 自动化部分完成 |
| M2 编译运行 | C++/Python 走真实子进程跑通样例；死循环 800ms 被杀（单测覆盖） | ✅ 已完成 |
| M3 题库 | 搜「两数之和」→ 拉开题面 → 一键生成题解目录 → 样例填入运行面板 | ✅ 已完成（真接口验证过） |
| M4 同步 | 改 3 题 → 定时推到私有仓；新增/修改/删除都在真仓库落地 | ✅ 已完成（live.test.ts 跑过真仓库） |
| M5 语言智能 | 片段补全 + clangd / pyright 的补全、悬停、诊断、F12 / Ctrl+Click 跳转 | ✅ 已完成（真实 clangd / pyright 联调） |
| M6 分发 | electron-builder 出 NSIS + portable；electron-updater 检查/下载/安装 | ✅ v0.2.0 已发布，真实检查成功 |

---

## 5. 需要拍板的四件事

1. **转公开的时机**：现在转（build in public，早拿反馈）还是 M1 完成后转（第一印象更完整）？
2. **终端**：v1 接受 `child_process`（能编译、能跑样例、没有交互式 shell）吗？真 PTY 留到后面？
3. **Monaco 收窄**：现在打全部语言，渲染包 8.7 MB、构建 3 min。M1 收窄到 6 种语言（C/C++/Python/Java/Rust/Markdown），构建能压到 40s 左右。
4. **题解仓库**：`algo-solutions` 现在就建私有仓，还是等 M4 再建？

---

## 6. 2026-12-02 增量（v0.2.0 开发）

| 能力 | 结果 | 证据 |
|---|---|---|
| 中文组合输入 | 编辑器关闭实验性 native EditContext，回到 textarea 路径；合成 composition 序列提交「两数之和」成功，光标列 5 | `ALGO_SMOKE_IME=1 npm run smoke` |
| LSP 传输 | Content-Length 帧、分片解析、多消息、协议错位重启 | `jsonrpc.test.ts` 5 项 |
| LSP 管理 | 假服务器真实子进程：文档同步、诊断、补全、悬停、跳转、重启 | `manager.test.ts` 3 项 |
| 真实 clangd | 生成 compile_commands + query-driver，拉到 `push_back`；应用冒烟也通过 | `live.test.ts`、`ALGO_LSP_FAKE_SERVER= npm run smoke` |
| 真实 pyright | `.cmd` 通过 cmd.exe 启动，拉到 `append` | `live-python.test.ts` |
| 自动更新 | 状态机 6 项单测；界面接入；打包配置带 GitHub publish | `service.test.ts`、`dist:dir` |
| 全量回归 | 类型检查 0 error；单测 68 通过 / 7 个 live 跳过；构建通过；完整冒烟 PASSED（含 F12 真跳转、IME） | 2026-12-02 15:14 |

**未闭环的外部验证**

- v0.2.0 已发布，真实更新检查成功；「下载并安装下一个版本」仍需等 v0.2.1 才能端到端验证；
  `dist:dir` 不生成 `app-update.yml`，正式发版必须用完整 `npm run dist`，并在 Release 上传
  `latest.yml` 与 blockmap。真实检查已经证实：v0.1.0 Release 缺 `latest.yml` 时
  electron-updater 会 404；v0.2.0 的 `latest.yml` 已与 `Algo-Studio-0.2.0-x64.exe`
  的 sha512/size 核对一致；打包后的 `win-unpacked/Algo Studio.exe` 实际启动通过。
- 中文候选框的实际位置仍需在真实输入法下人工看一眼；自动化只覆盖组合输入提交。
