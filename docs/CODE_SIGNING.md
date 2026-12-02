# 代码签名（SignPath Foundation）

> 作者：黄瀚轩（GitHub `hhxpoint`）| v0.2.0 仍未签名；SignPath 申请已于 2026-12-02 提交，等待审核。

## 当前状态

- v0.2.0 及之前：没有代码签名，SmartScreen 会显示「未知发布者」。
- 2026-12-02 已提交 [SignPath Foundation](https://signpath.org/) 免费开源签名申请，等待人工审核。
  证书签发给 SignPath Foundation，用户看到的发布者是 `SignPath Foundation`，
  而不是 `hhxpoint` / 黄瀚轩。这是免费路线的取舍。
- 如果 SignPath 因项目信誉不足拒绝，备选是 Certum Open Source 云签名（约 €49/年，
  发布者显示 `Open Source Developer, 黄瀚轩`）。见 [SECURITY.md](SECURITY.md)。

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).

- Committers and reviewers: [@hhxpoint](https://github.com/hhxpoint)
- Approvers: [@hhxpoint](https://github.com/hhxpoint)（仓库所有者；每次签名请求人工批准）
- 发布构建：只对 `v*` tag，在 GitHub-hosted runner 上执行 `.github/workflows/release-signed.yml`；
- 维护者必须为 GitHub 与 SignPath 启用 MFA；
- 隐私说明：[PRIVACY.md](PRIVACY.md)。

## 申请条件对照

SignPath Foundation 的免费证书要求（摘自其 Terms，2026-12）：

- OSI 批准的开源协议，且没有商业双许可；本项目为 MIT；
- 不包含专有组件；本项目依赖 Electron / React / Monaco 等均为 OSI 许可；
- 项目仍在维护、已经发布、有下载页面或文档；本项目有 README + GitHub Releases；
- 二进制由自己的源码构建；签名前必须把构建放到 GitHub Actions；
- 每次签名人工批准；维护者启用 MFA；
- 对可执行程序有“可验证的项目信誉”要求。**项目 2026-11-29 才创建、目前 0 star，
  这一条有被拒风险**，申请时如实填写即可。

## 一次性开通步骤（需要你本人操作）

1. 在 <https://signpath.io> 注册账号，安装并授权 [SignPath GitHub App](https://github.com/apps/signpath)
   访问 `hhxpoint/algo-studio`；
2. 在 <https://signpath.org/apply> 提交开源项目申请：仓库 URL、MIT 许可、项目说明、
   下载页（GitHub Releases）、维护者信息；等待人工审核；
3. 审核通过后，在 SignPath 里创建 Project，连接 GitHub.com trusted build system；
4. 把 `.signpath/artifact-configuration.xml` 上传为 Artifact Configuration
   （slug 建议 `algo-studio-installers`）；
5. 创建 Signing Policy（slug 建议 `release-signing`），Approver 设为 `hhxpoint`；
6. 在 GitHub 仓库 Settings → Secrets and variables → Actions 配置：
   - Secret：`SIGNPATH_API_TOKEN`（SignPath 用户 API token）
   - Variables：
     - `SIGNPATH_ENABLED=true`
     - `SIGNPATH_ORGANIZATION_ID`
     - `SIGNPATH_PROJECT_SLUG`
     - `SIGNPATH_SIGNING_POLICY_SLUG`
     - `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`

## 发版流程

`.github/workflows/release-signed.yml` 只在 `v*` tag 触发，且要求
`SIGNPATH_ENABLED=true`；未配置时不会误发未签名 Release。

1. 把 `package.json` 版本改成与 tag 一致（例如 `0.2.1`），提交并推送；
2. 打 tag 并推送：`git tag v0.2.1 && git push origin v0.2.1`；
3. Workflow 在 `windows-latest` 上 `npm ci`、测试、`npm run dist`；
4. 上传未签名安装器到 GitHub Actions artifact；
5. SignPath Action 提交签名请求，等待人工批准，下载签名后的 ZIP；
6. `scripts/make-release-metadata.mjs` 重新生成 `latest.yml` 和 `SHA256SUMS.txt`
   （签名会改变哈希，不能沿用未签名版本的 `latest.yml`）；
7. 校验签名，创建 GitHub Release，附件只放签名后的安装器和元数据；
8. 自动更新从该版本起继续使用新的 `latest.yml`。

## 签名验证

```powershell
Get-AuthenticodeSignature .\Algo-Studio-0.2.1-x64.exe | Format-List
# Status 应为 Valid，SignerCertificate.Subject 包含 SignPath Foundation

signtool verify /pa /v .\Algo-Studio-0.2.1-x64.exe
```

签名只解决发布者身份；SmartScreen 信誉仍需下载量和时间，杀毒软件误报也可能继续存在。

## 签名范围与已知限制

- 当前 Workflow 只签 GitHub Release 里下载的安装器（NSIS + portable）；
- 安装后的 `Algo Studio.exe` 来自安装包内部，暂未单独签名；
  如需完整覆盖，后续可在打包前先把 `win-unpacked/Algo Studio.exe` 送签，再重新封装；
- 自动更新下载的也是签名安装器，`latest.yml` 的 sha512 由签名后文件重新计算。
