# 打包与发版

## 产物

`npm run dist` 先执行 `npm run fetch:toolchains`（首次下载内置编译器，之后跳过），再产出安装包与更新元数据，都落在 `release/`：

| 文件 | 用途 |
|---|---|
| `Algo-Studio-<版本>-x64.exe` | NSIS 安装包，可选安装目录、建桌面快捷方式；**推荐**，装一次后启动不再解压 |
| `Algo-Studio-<版本>-portable.exe` | 免安装版，拷走就能用；每次启动都要解压内置工具链，首启约 1–2 分钟 |
| `latest.yml` | electron-updater 的版本元数据，**必须上传到 Release** |
| `Algo Studio-<版本>-x64.exe.blockmap` | 增量更新用；缺了只能全量下载 |

`npm run dist:dir` 只产出 `release/win-unpacked/`，**不会生成 `app-update.yml` / `latest.yml`**；
要验证自动更新必须用完整的 `npm run dist`。

> 教训：v0.1.0 的 Release 没上传 `latest.yml`，electron-updater 检查时直接 404。
> 从 v0.2.0 起，`latest.yml` 与安装器、blockmap 一样是发版必需项。

## 本地打包

```bash
npm run fetch:toolchains   # 首次：w64devkit / Python embed / clangd / pyright
npm run dist
```

`vendor/toolchains` 由 electron-builder 放进 `resources/toolchains`，不提交 Git。
内置 C++/Python 后安装包会显著变大；Java / Rust 仍依赖本机工具链。

国内网络建议先给 electron-builder 的二进制走镜像（它要去 GitHub 下 NSIS / winCodeSign）：

```ini
# .npmrc（不要提交）
electron_mirror=https://npmmirror.com/mirrors/electron/
```

```bash
# PowerShell
$env:ELECTRON_BUILDER_BINARIES_MIRROR='https://npmmirror.com/mirrors/electron-builder-binaries/'
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'
npm run dist
```

## 发版（未签名，本地应急）

> 正式发版优先走下面的「签名发版（SignPath）」；本节只用于本地验证或 SignPath 不可用时的应急。

```bash
# 1. 改版本号（package.json 的 version）
# 2. 打包（必须完整 dist，才能生成 app-update.yml / latest.yml）
npm run dist
# 3. 打 tag 并推
git tag v0.2.0 && git push origin v0.2.0
# 4. 建 Release，四个产物都要挂
gh release create v0.2.0 \
  "release/Algo-Studio-0.2.0-x64.exe" \
  "release/Algo-Studio-0.2.0-portable.exe" \
  "release/latest.yml" \
  "release/Algo-Studio-0.2.0-x64.exe.blockmap" \
  --title "v0.2.0" --notes-file docs/releases/v0.2.0.md
```

## 签名发版（SignPath）

准备工作和一次性开通见 [CODE_SIGNING.md](CODE_SIGNING.md)。开通后：

1. 改 `package.json` 版本并提交；版本必须与 tag 一致；
2. 打 `v*` tag 并 push；
3. `.github/workflows/release-signed.yml` 在 Windows runner 上构建、测试、打包；
4. 上传未签名安装器到 Actions artifact，提交 SignPath 签名请求；
5. Approver 在 SignPath 里人工批准；
6. 下载签名产物，`scripts/make-release-metadata.mjs` 重新生成 `latest.yml` / `SHA256SUMS`；
7. 校验 `Get-AuthenticodeSignature` 为 `Valid` 后创建 GitHub Release。

签名后的 Release **不需要 blockmap**（签名会改变文件，旧 blockmap 失效）；
自动更新会全量下载签名安装器。

## 自动更新

- 更新源：GitHub Releases（`package.json` 的 `build.publish`），应用内只检查、提示，
  **下载和安装都需要用户点确认**。免安装版不启用自动更新。
- 流程：启动 8 秒后检查（仅安装版）→ 发现新版本 → 用户点「下载更新」→ 下载完成 →
  「重启并安装」。开发环境可用状态栏「检查更新…」手动触发。
- 安装包没有代码签名，自动更新下载的安装器仍可能触发 SmartScreen；需要用户手动放行。
- 端到端验证：装 v0.2.0 之前的版本，发布 v0.2.0 后启动应用，确认能检查、下载、重启安装。
  在完成这一步之前，只能证明状态机与打包配置正确，不能宣称线上自动更新已验证。

## 关于签名

当前产物**没有代码签名证书**，Windows 第一次运行会弹 SmartScreen「已保护你的电脑」，
点「更多信息 → 仍要运行」即可。安全边界、校验方法和误报处理见 [SECURITY.md](SECURITY.md)，
SignPath 方案见 [CODE_SIGNING.md](CODE_SIGNING.md)。

`package.json` 里现在是 `build.win.signExecutable: false`：**保留资源/版本信息编辑，只跳过
electron-builder 自己的签名**。SignPath 是在构建完成后签安装器，所以保持这个设置即可。

如果改用本地证书/云签名：

1. 配置 `CSC_LINK` / `CSC_KEY_PASSWORD`（或 `build.win.certificateFile` / `certificatePassword`）；
2. 把 `build.win.signExecutable` 设为 `true`；
3. 重新 `npm run dist`，确认 `latest.yml` 里的安装器哈希已更新。

签名解决发布者身份，SmartScreen 下载信誉仍需要时间或 EV/托管签名累积。

## 已知限制

- 只出 x64；arm64 需要另一次 `--arm64` 构建
- 安装包 ~120MB，主要是 Chromium 本体
- v0.2.0 的真实更新检查已通过；「下载并安装下一个版本」仍需等 v0.2.1 验证
