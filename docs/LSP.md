# 语言服务（LSP）设计

> 作者：黄瀚轩（GitHub `hhxpoint`）
> 对应 M5。目标不是把 VS Code 的整个语言栈搬进来，而是让刷题最常用的
> 「补全 / 悬停 / 诊断 / 跳转」在 C++ 与 Python 上可靠工作。

## 1. 进程与数据流

```text
Renderer (Monaco)
  │  IPC: lsp:complete / lsp:hover / lsp:definition / lsp:sync
  ▼
Main (ipc/lsp.ts)
  │  校验路径在工作区内、内容 ≤ 6MB、行列合法
  ▼
LspManager (core/lsp/manager.ts)
  │  文档 didOpen/didChange、请求超时、诊断回调
  ▼
RpcConnection (core/lsp/jsonrpc.ts)
  │  Content-Length 帧
  ▼
clangd / pyright-langserver（本机子进程）
```

- 主进程持有子进程和文档状态；渲染进程只做 Monaco provider 映射。
- 没有引入 `monaco-languageclient`：Monaco 0.58 与 11.x languageclient 的版本绑定太紧，
  而且我们只需要四个能力，自己映射字段更可控。

## 2. 传输层

- 只接受 `Content-Length` 头；分片、多条消息、大小写都覆盖。
- 单条消息上限 16MB；缺头、非法长度、JSON 损坏直接抛 `ProtocolError`，
  上层重启服务器，而不是继续猜边界。
- 服务器发来的请求必须响应：
  - `workspace/configuration` → 对应数量的 `null`
  - `workspace/workspaceFolders` → 当前根目录
  - `workspace/applyEdit` → `{ applied: false }`
  - `client/registerCapability` / `window/workDoneProgress/create` → `null`
- 单个请求超时（补全 7s、悬停/跳转 5s、初始化 20s）不会杀服务器，只返回空结果并记日志。

## 3. 服务器探测

优先级：设置里的路径 → 环境变量 → PATH → 常见安装位置。

- C++：`ALGO_CLANGD_PATH`、`clangd`、LLVM、Visual Studio 2022、MSYS2、JetBrains、VS Code 扩展目录。
- Python：`ALGO_PYRIGHT_PATH`、`pyright-langserver`、npm 全局目录、Python Scripts、`~/.local/bin`。
- Windows 的 `.cmd` / `.bat` 通过 `cmd.exe /d /s /c` 启动，避免 `spawn` 直接 ENOENT。
- 设置保存后会清空探测缓存并重启会话。

## 4. clangd 的编译数据库

单文件的 C++ 刷题代码通常没有 `compile_commands.json`。clangd 在没有编译命令时
会退回到内置 clang 驱动，找不到 MSYS2 的 libstdc++ 头文件，补全就会只剩关键字。

做法：

1. 优先读 `userData/lsp/clangd-<hash>/compile_commands.json` 缓存，秒开；
   缓存不存在时才扫描工作区 C/C++ 文件（最多 3000 个，忽略 `node_modules`/`out` 等）。
2. 数据库命令为 `"<g++>" -std=c++17 -fsyntax-only "<file>"`，
   启动 clangd 时传 `--compile-commands-dir=<dir> --query-driver=<g++>`。
3. clangd 用 `g++ -E -v` 提取系统头文件路径；PCH 临时目录指向 `userData/lsp/tmp`。
4. 命中缓存时 1.5s 后在后台重新扫描校对，差异只写一次盘，不阻塞会话。
5. 新建/修改文件时只追加一条记录；写入串行化，先写 `.tmp` 再原子 rename，
   避免 clangd 监听时读到半个 JSON。
6. 编译数据库模块由单测覆盖：目录过滤、数量上限、命令引号、落盘往返、损坏回退。

> 启动早期日志里的 `System include extraction: driver clang not found in PATH`
> 是编译数据库加载前的 fallback 探测，不影响后续结果，可以忽略。

## 5. 就绪与诊断

- `initialize` 成功后进入 `indexing`。
- clangd 第一次 `publishDiagnostics` 或 4s 超时后标记 `ready`；补全会等 ready。
- 诊断只转发工作区内的文件，渲染进程按 URI 找到已打开模型并设置 Monaco markers。
- Python 在初始化后立即 ready，pyright 自己处理分析队列。

## 6. 跳转

- 没有使用 Monaco 内置的 definition action：单编辑器 + 多标签下，内置
  `openCodeEditor` 只会找已经挂载的编辑器，不会替我们开新标签。
- F12 与 Ctrl+Click 走自定义命令：拿当前位置 → `lsp:definition` → App 打开目标文件 →
  `restoreCursor` 定位到行列。
- 结果过滤工作区外的系统头文件；过滤后为空时提示「没有找到定义」。

## 7. 安全边界

- 所有文件路径必须通过 `isInsideWorkspace`；内容 ≤ 6MB。
- 语言服务器是用户本机的可执行文件（自动探测或用户指定），不下载、不联网注册。
- 子进程不继承渲染进程输入；命令与参数由主进程构造。
- 应用退出时发送 `shutdown`/`exit`，再用进程树强杀兜底。

## 8. 测试矩阵

| 层级 | 用例 | 是否联网/装服务 |
|---|---|---|
| 帧解析 | 分片、多消息、中文长度、缺头 | 否 |
| 管理器 | 假服务器子进程：同步/诊断/补全/悬停/跳转/重启 | 否 |
| 真实 clangd | `vector<int> v; v.pu` → `push_back` | 需 clangd + g++ |
| 真实 pyright | `data.ap` → `append` | 需 pyright |
| 应用冒烟 | 假服务器走完整 IPC；真实 clangd 也跑一遍 | 可选 |

## 9. 已知限制

- clangd 的交叉文件索引依赖编译数据库；工作区特别大时启动会慢。
- pyright 的 `workspace/configuration` 目前全部回空，复杂项目可能需要 `pyrightconfig.json`。
- 没有实现 `didClose`、重命名、代码动作、语义高亮；先保证刷题高频路径。
- 外挂语言服务是可选增强：没装时编辑器仍可正常编辑和运行。
