# 许可

- 本仓库以 [GPL-3.0-only](../LICENSE) 发布。
- 共享代码（`crates/`、`app/ui/`、`app/shared/`、`core/`、`proto/`）的版权全部归 OpenWeir。为保持这一点，这些目录只接受维护者的提交（见 `.github/CODEOWNERS`），外部 PR 只收视图、打包和文档。
- 依赖：
  - [NSH](https://nsh.dev)（含 NSH Elements）：Apache-2.0，与 GPL-3.0 兼容。
  - [openweir/mihomo](https://github.com/openweir/mihomo)：GPL-3.0，基于 MetaCubeX/mihomo。
  - [subconv](https://github.com/openweir/subconv)：GPL-3.0。
- 各端 App 的「设置 › 关于 › 开源许可」列出全部第三方组件及其许可。
- CI 的许可门禁检查依赖树，新增依赖的许可都要能与 GPL-3.0 并用。
