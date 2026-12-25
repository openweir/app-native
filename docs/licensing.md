# 许可

- 本仓库以 [GPL-3.0-only](../LICENSE) 发布。
- 共享代码（`crates/`、`app/ui/`、`app/shared/`、`core/`、`proto/`）的版权全部归 OpenWeir。为保持这一点，这些目录只接受维护者的提交（见 `.github/CODEOWNERS`），外部 PR 只收视图、打包和文档。
- 依赖：
  - [NSH](https://nsh.dev)（含 NSH Elements）：Apache-2.0，与 GPL-3.0 兼容。
  - [openweir/mihomo](https://github.com/openweir/mihomo)：GPL-3.0，基于 MetaCubeX/mihomo。
  - [subconv](https://github.com/openweir/subconv)：GPL-3.0。
- CI 的许可门禁分两部分：
  - **Rust 依赖树**（`deny.toml`）：业务层与绑定会被其他客户端复用，第三方依赖只允许宽松许可（MIT、Apache-2.0、BSD、ISC、MPL-2.0 等），拒绝第三方 GPL、AGPL、LGPL；本仓库自己的 crate 不发布，不在检查范围内。
  - **Go 内核**（`go-licenses`）：只随本仓库的桌面端和 Android 端发布，这些应用本身是 GPL-3.0，所以允许 GPL 系依赖（如 mihomo），只拒绝禁止类和许可未知的依赖。Linux runner 在安装扫描器后设置 `GOOS=darwin GOARCH=arm64 CGO_ENABLED=1`，让 `go list` 和 `go-licenses` 按 Apple Silicon 的构建条件选择 `./apple` 依赖。实际的 C 归档仍在 macOS 构建。
- Android 的 `:app:verifyReleaseLicenses` 检查 release 运行时依赖。新增或升级 Maven 组件需要先审核许可再更新名单；本地 NSH AAR 来自固定 SHA-256 的归档。
- **第三方声明**：每个安装包都带一份 `THIRD_PARTY_NOTICES.txt`，列出随包发布的 Rust、Go、Android 依赖与内置素材，附许可全文，开头是应用自己的 GPL-3.0。打包时由 `cargo xtask notices` 按实际依赖生成，缺少任何一份许可文本都会让构建失败；做法和补文本的步骤见 [packaging/README.md](../packaging/README.md#third-party-notices)。App 内不设许可页面。
- PR 合入 `develop`（见 [packaging/README.md](../packaging/README.md#releasing)）：在 `develop` 和 `main` 的分支规则中要求通过 CI 和代码所有者审批，确认 `.github/CODEOWNERS` 中的维护者有写权限。
