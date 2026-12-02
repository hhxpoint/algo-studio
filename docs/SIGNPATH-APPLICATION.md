# SignPath Foundation 申请材料

> 用途：提交 <https://signpath.org/apply> 的 HubSpot 表单。下面的英文可直接粘贴。
> 需要账号所有者补充：联系邮箱、是否已启用 MFA、是否同意 SignPath Foundation Terms。

## 项目事实

| 项 | 值 |
|---|---|
| Project name | Algo Studio |
| Repository | https://github.com/hhxpoint/algo-studio |
| License | MIT（OSI-approved，无商业双许可） |
| Type | 本地优先的 Windows 算法刷题客户端（Electron） |
| Release page | https://github.com/hhxpoint/algo-studio/releases |
| Docs | https://github.com/hhxpoint/algo-studio#readme |
| Maintainer | 黄瀚轩（GitHub `hhxpoint`） |
| Commercial | No（免费、开源、非商业） |
| Telemetry | None |
| Code signing policy | https://github.com/hhxpoint/algo-studio#code-signing-policy |
| Privacy policy | https://github.com/hhxpoint/algo-studio/blob/main/docs/PRIVACY.md |
| Build | GitHub Actions `release-signed.yml` on `windows-latest`，tag `v*`，artifact 上传后提交签名 |
| Artifacts | NSIS installer + portable exe；ProductName `Algo Studio`，ProductVersion/FileVersion 由 tag 写入 |
| Contact email | 待填（必须是可收外部邮件的地址） |

## 英文简介（可粘贴）

**Short description (one sentence)**

Algo Studio is a local-first desktop client for competitive programming: fetch problems from LeetCode/Luogu, edit with Monaco, compile and run locally, and sync solutions to the user's own GitHub repository.

**What problem does it solve?**

Competitive programmers usually keep the problem statement in a browser, the solution in an editor, and a terminal in another window. Algo Studio puts problem browsing, a Monaco editor, local compile/run with sample judging, and GitHub sync into one Windows app. It stores everything in a normal folder and works offline except for fetching problems, syncing GitHub, and checking for updates.

**Why open source?**

The project is MIT-licensed, has no commercial edition, no telemetry, and no proprietary components. The full source, build scripts, and release workflow are in the public repository. We want users and reviewers to be able to verify that the signed binary is built from the tagged source.

**Code signing policy summary**

Free code signing provided by SignPath.io, certificate by SignPath Foundation. Committers/reviewers and approvers are listed in the repository's Code signing policy and CODEOWNERS; every signing request is manually approved; releases are built on GitHub-hosted runners from `v*` tags. The app has no telemetry; network access happens only when the user requests problem fetching, GitHub sync, or update checks.

**What will be signed?**

The two Windows release artifacts:
- `Algo-Studio-<version>-x64.exe` (NSIS installer)
- `Algo-Studio-<version>-portable.exe` (portable executable)

The GitHub Actions workflow uploads them as an Actions artifact; SignPath's artifact configuration restricts product name/version/company metadata and signs both with Authenticode.

## 审核风险（如实说明）

项目 2026-11-29 才创建，目前 0 star、下载量很小。SignPath Foundation 对可执行程序要求
“certain verifiable reputation”，因此存在因项目信誉不足被拒的可能。仓库侧已准备好
CI 构建、签名策略、隐私说明和 CODEOWNERS；如果被拒，备选 Certum Open Source 云签名
（约 €49/年，发布者显示 Open Source Developer, 黄瀚轩）。

## 通过后的开通清单

1. SignPath 里连接 GitHub.com trusted build system，并安装 SignPath GitHub App；
2. 上传 `.signpath/artifact-configuration.xml`，slug 例如 `algo-studio-installers`；
3. 创建 signing policy，slug 例如 `release-signing`，Approver 为 `hhxpoint`；
4. 仓库变量：`SIGNPATH_ENABLED=true`、`SIGNPATH_ORGANIZATION_ID`、`SIGNPATH_PROJECT_SLUG`、
   `SIGNPATH_SIGNING_POLICY_SLUG`、`SIGNPATH_ARTIFACT_CONFIGURATION_SLUG`；
   Secret：`SIGNPATH_API_TOKEN`；
5. 版本号改为 0.2.1，提交后打 `v0.2.1` tag；
6. 在 SignPath 人工批准签名请求，等待 workflow 创建 Release；
7. 用 `Get-AuthenticodeSignature` 验证签名，再更新 README 的发布者说明。
