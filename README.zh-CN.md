# OpenWeir（app-native）

[English](README.md) · 简体中文

OpenWeir 的 macOS、Windows、Linux、Android 客户端，用 [NSH](https://nsh.dev)（Native Shell）开发：业务层是一套 Rust 代码，各端都是原生界面，界面按 `openweir/design` 里各端的设计稿做。

iOS 版另行维护（闭源）。

> 状态：规划与技术验证（M0）阶段，还没有可以安装的版本。

## 目录

| 路径 | 内容 |
| --- | --- |
| `app/ui/` | NSH Elements 没有的组件，以及 `skins/` 下各端的样式预设 |
| `app/shared/` | 各端共用的页面内容区与界面状态 |
| `app/macos/`、`app/windows/`、`app/linux/`、`app/android/` | 各端的导航外壳与布局 |
| `crates/` | Rust 业务层：protocol、client、store、profiles、accounts、i18n、platform、nsh-bindings、ffi |
| `core/` | 包住[增强版 mihomo](https://github.com/openweir/mihomo) 内核的 Go 宿主层：engine、admission、控制分发器、Windows 与 Linux 服务、Apple 扩展和 Android 的入口 |
| `proto/` | `control.proto`，界面与内核之间唯一的控制通道 |
| `apple/` | macOS 系统扩展及其管理库 |
| `android/` | Gradle 宿主 App 和 `:vpn` VpnService |
| `packaging/` | macOS 打包与公证、Windows 安装器、Linux deb/rpm、更新清单 |
| `docs/` | [架构](docs/architecture.md)、[决策](docs/decisions.md)、[功能对照清单](docs/parity.md)、[许可](docs/licensing.md) |

各种格式的订阅都由 [subconv](https://github.com/openweir/subconv) 读取。

## 参与贡献

欢迎外部提交视图、打包和文档方面的 PR。共享代码（`crates/`、`app/ui/`、`app/shared/`、`core/`、`proto/`）只由维护者修改，原因见[许可](docs/licensing.md)。

## 许可证

[GPL-3.0-only](LICENSE)。
