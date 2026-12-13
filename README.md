# OpenWeir (app-native)

English · [简体中文](README.zh-CN.md)

The OpenWeir client for macOS, Windows, Linux and Android, built with [NSH](https://nsh.dev) (Native Shell): one Rust business layer and native UI on every platform, following the platform designs in `openweir/design`.

The iOS app is maintained separately (closed source).

> Status: planning and technical validation (M0). Nothing here is ready to install yet.

## Layout

| Path | Contents |
| --- | --- |
| `app/ui/` | Components NSH Elements lacks, plus per-platform style presets in `skins/` |
| `app/shared/` | Page content and UI state shared by every platform |
| `app/macos/`, `app/windows/`, `app/linux/`, `app/android/` | Each platform's navigation shell and layout |
| `crates/` | Rust business layer: protocol, client, store, profiles, accounts, i18n, platform, nsh-bindings, ffi |
| `core/` | Go host layer around the [enhanced mihomo](https://github.com/openweir/mihomo) core: engine, admission, control dispatcher, Windows and Linux services, the Apple extension and Android entry points |
| `proto/` | `control.proto`, the only control channel between the UI and the core |
| `apple/` | macOS system extension and its manager |
| `android/` | Gradle host app and the `:vpn` VpnService |
| `packaging/` | macOS bundle and notarization, Windows installer, Linux deb/rpm, updater manifest |
| `docs/` | [Architecture](docs/architecture.md), [decisions](docs/decisions.md), [parity checklist](docs/parity.md), [licensing](docs/licensing.md) |

Subscriptions in every format are read by [subconv](https://github.com/openweir/subconv).

## Contributing

Outside pull requests are welcome for views, packaging and documentation. The shared code (`crates/`, `app/ui/`, `app/shared/`, `core/`, `proto/`) is changed by the maintainers only; see [licensing](docs/licensing.md).

## License

[GPL-3.0-only](LICENSE).
