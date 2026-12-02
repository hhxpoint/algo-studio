# 打包与发版

## 产物

`npm run dist` 会产出安装包与更新元数据，都落在 `release/`：

| 文件 | 用途 |
|---|---|
| `Algo Studio-<版本>-x64.exe` | NSIS 安装包，可选安装目录、建桌面快捷方式 |
| `Algo Studio-<版本>-portable.exe` | 免安装版，拷走就能用 |
| `latest.yml` | electron-updater 的版本元数据，**必须上传到 Release** |
| `Algo Studio-<版本>-x64.exe.blockmap` | 增量更新用；缺了只能全量下载 |

`npm run dist:dir` 只产出 `release/win-unpacked/`，**不会生成 `app-update.yml` / `latest.yml`**；
要验证自动更新必须用完整的 `npm run dist`。

> 教训：v0.1.0 的 Release 没上传 `latest.yml`，electron-updater 检查时直接 404。
> 从 v0.2.0 起，`latest.yml` 与安装器、blockmap 一样是发版必需项。

## 本地打包

```bash
npm run dist
```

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

## 发版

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
点「更多信息 → 仍要运行」即可。安全边界、校验方法和误报处理见 [SECURITY.md](SECURITY.md)。

要消除「未知发布者」必须拿到可信证书：

1. 购买 OV / EV 代码签名证书，在构建机配置 `CSC_LINK` / `CSC_KEY_PASSWORD`
   （或 `build.win.certificateFile` / `certificatePassword`）；
2. 同时**去掉 `package.json` 里的 `build.win.signAndEditExecutable: false`**，
   否则 electron-builder 会连签名和资源编辑一起跳过；
3. 重新 `npm run dist`，确认 `latest.yml` 里的安装器哈希已更新。

也可以评估 Azure Trusted Signing 或面向开源项目的 SignPath Foundation；
签名解决发布者身份，SmartScreen 下载信誉仍需要时间或 EV/托管签名累积。

## 已知限制

- 只出 x64；arm64 需要另一次 `--arm64` 构建
- 安装包 ~120MB，主要是 Chromium 本体
- v0.2.0 的真实更新检查已通过；「下载并安装下一个版本」仍需等 v0.2.1 验证
