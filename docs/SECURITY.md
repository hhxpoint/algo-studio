# 安全与校验

> 作者：黄瀚轩（GitHub `hhxpoint`）
> 适用版本：v0.4.1

## 当前签名状态

v0.4.1 的安装包**没有代码签名证书**，electron-builder 在构建时会跳过签名：

```text
file signing skipped via signExecutable configuration  file=release\win-unpacked\Algo Studio.exe
```

因此 Windows SmartScreen 会显示「未知发布者」或「Windows 已保护你的电脑」。
这是**未签名程序的预期行为**，不等于检测到病毒；它表示系统没有可验证的发布者身份和下载信誉。

## 校验下载

每个 Release 都附带 `SHA256SUMS.txt`。下载后在本机核对：

```powershell
Get-FileHash .\Algo-Studio-0.4.1-x64.exe -Algorithm SHA256
Get-FileHash .\Algo-Studio-0.4.1-portable.exe -Algorithm SHA256
```

v0.4.1 的 SHA256：

| 文件 | SHA256 |
|---|---|
| `Algo-Studio-0.4.1-x64.exe` | `5403d608981ec702f1c3562a22c486a34eac1b932dee9f4bd25777adadf903c6` |
| `Algo-Studio-0.4.1-portable.exe` | `6aecebee0fee0b88d09ff053fa9d8d881a9122aeaf555bde9992a7da24d49871` |

GitHub 也会为每个上传的资产计算服务器端 digest，可在 Release 资产详情里看到；
它与上面的值一致，说明下载到的文件与发布时上传的文件相同。

> 校验和能防传输损坏/篡改，但**不能替代代码签名**：它不能告诉 Windows「谁」发布了这个程序。
> 自动更新里的 `latest.yml` 会校验 `sha512`，同样只保证完整性，不证明发布者身份。

## 如果杀毒软件报毒

Electron / NSIS 的未签名安装包被 Defender 或其他杀毒软件误报是常见情况。请先记录：

1. 是 SmartScreen 的「未知发布者」，还是杀毒软件给出具体检测名（例如 `Trojan:Win32/...`）；
2. 文件名、SHA256、检测名和截图。

如果只是 SmartScreen：点「更多信息 → 仍要运行」。
如果是具体病毒检测：不要直接放行，先把样本提交给对应厂商复核
（Microsoft 可在 <https://www.microsoft.com/en-us/wdsi/filesubmission> 提交），
同时在仓库开 issue 附上信息。

## 消除警告的路线

要真正消除「未知发布者」，必须有可信的代码签名。当前优先推进 **SignPath Foundation**
的免费开源签名（证书签发给基金会，用户看到的发布者是 `SignPath Foundation`），
申请条件、仓库策略、GitHub Actions 和验证流程见 [CODE_SIGNING.md](CODE_SIGNING.md)。
如果审核因项目信誉不足未通过，备选是 Certum Open Source 云签名（约 €49/年，
发布者显示 `Open Source Developer, 黄瀚轩`）。

其他路线：

1. **OV / EV 代码签名证书**：购买后在构建机配置 `CSC_LINK` / `CSC_KEY_PASSWORD`，
   并相应调整 `package.json` 的签名设置。
2. **Azure Artifact Signing**：按微软当前政策完成身份/组织验证，适合持续集成签名；
   个人 Public Trust 目前仅限美国/加拿大，中国大陆不适用。
3. **SignPath Foundation**：面向符合条件的开源项目提供免费签名，需要 GitHub Actions
   可验证构建、代码签名策略和人工批准。

签名只解决「发布者是谁」；SmartScreen 的下载信誉仍需要时间或 EV/托管签名累积。
在拿到证书之前，任何声称能“去掉 SmartScreen”的做法都不应该被采用，包括自签名证书。
