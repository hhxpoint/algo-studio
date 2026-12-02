# SignPath 签名配置使用说明
#
# 这个文件需要在 SignPath UI 里创建 Artifact Configuration 时上传/粘贴。
# 它不是 electron-builder 的配置。
#
# 1. 先按 docs/CODE_SIGNING.md 完成 SignPath Foundation 申请和项目创建；
# 2. 在 SignPath -> Project -> Artifact configurations -> New 上传本文件；
# 3. slug 与 GitHub variable SIGNPATH_ARTIFACT_CONFIGURATION_SLUG 保持一致；
# 4. 版本参数由 .github/workflows/release-signed.yml 传入。
