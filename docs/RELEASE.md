# 打包与发版

## 产物

`npm run dist` 会产出两种东西，都落在 `release/`：

| 文件 | 用途 |
|---|---|
| `Algo Studio-<版本>-x64.exe` | NSIS 安装包，可选安装目录、建桌面快捷方式 |
| `Algo Studio-<版本>-portable.exe` | 免安装版，拷走就能用 |

`npm run dist:dir` 只产出 `release/win-unpacked/`，用来快速验证打包结果，不发版。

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
# 2. 打包
npm run dist
# 3. 打 tag 并推
git tag v0.1.0 && git push origin v0.1.0
# 4. 建 Release 并挂上两个 exe
gh release create v0.1.0 "release/Algo Studio-0.1.0-x64.exe" "release/Algo Studio-0.1.0-portable.exe" \
  --title "v0.1.0" --notes-file docs/releases/v0.1.0.md
```

## 关于签名

当前产物**没有代码签名证书**，Windows 第一次运行会弹 SmartScreen「已保护你的电脑」，
点「更多信息 → 仍要运行」即可。要去掉这个提示需要买一张代码签名证书（OV/EV），
在 `package.json` 的 `build.win` 里配 `certificateFile` / `certificatePassword`。

## 已知限制

- 只出 x64；arm64 需要另一次 `--arm64` 构建
- 安装包 ~120MB，主要是 Chromium 本体
- 自动更新（`electron-updater`）还没接；现在靠手动下载新版本覆盖
