# Algo Studio

本地优先的算法刷题客户端。题面直连洛谷 / 力扣，本地编译运行，VSCode 级编辑体验，题解自动同步到 GitHub。

> 状态：M0（骨架）开发中。

## 设计原则

1. **零服务器**：不依赖任何自建后端，联网只用于拉题面、GitHub 同步、按需下载语言服务器
2. **本地优先**：断网可完整刷题，同步失败自动排队重试
3. **结构防冲突**：多人共用一个仓库，各人独立子目录 + append-only 索引，不做合并博弈
4. **开箱即用**：不用装 git、不用配环境变量

## 技术栈

| 层 | 选型 |
|---|---|
| 壳 | Electron（与 VSCode 同源） |
| UI | React 19 + TypeScript + Vite（electron-vite） |
| 编辑器 | Monaco Editor（本地打包，禁用 CDN） |
| 终端 | xterm.js + node-pty |
| 编译执行 | child_process + 进程树强杀 + 超时/内存限制 |
| Git | isomorphic-git（纯 JS，无需用户装 git） |
| 凭据 | Electron safeStorage（Windows DPAPI） |
| 语言服务 | vscode-languageclient + clangd / pyright |

## 开发

```bash
npm install
npm run dev
```

## 路线图

- [x] M0 骨架：开窗、开目录、编辑、保存
- [ ] M1 编辑体验：多标签、命令面板、搜索替换、会话恢复
- [ ] M2 编译运行：工具链探测、终端、样例测试
- [ ] M3 题库：力扣搜索/拉题（洛谷后置）
- [ ] M4 同步：定时 commit/push、冲突与离线处理
- [ ] M5 语言智能：clangd / pyright
- [ ] M6 分发：安装包与自动更新

详细方案见 [`docs/PLAN.md`](../docs/PLAN.md)。

## License

MIT
