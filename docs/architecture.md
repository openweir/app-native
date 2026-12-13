# 架构

本文面向开发者，说明 app-native 的分层、各端宿主和控制面。决策编号见 [decisions.md](decisions.md)。

## 1. 分层

```text
平台视图（TSX，每端一套导航外壳与布局）
共享内容区与界面状态 app/shared（TSX）+ 组件 app/ui（基于 NSH Elements）
业务层 crates/*（Rust，五端共用，不依赖 NSH）── nsh-bindings（给 TSX）/ ffi（UniFFI，给 Swift、Kotlin）
   │ KernelBackend（crates/client）
   └─ control.proto ─▶ 内核宿主（core/，Go，内嵌增强版 mihomo）
         macOS   系统扩展（Swift）+ xcframework，fd 模式，provider message
         Android :vpn 前台 VpnService（Kotlin）+ Go .so，fd 模式，出站 socket 交给 protect()
         Windows openweir-service.exe（LocalSystem），命名管道
         Linux   openweir-service（systemd），Unix 套接字
订阅：subconv 读取所有格式，内核宿主直接使用
```

- 界面进程以普通用户权限运行，从不链接内核；内核只在宿主进程里运行。
- 控制面只有 `control.proto`：不启动 mihomo 的 HTTP 控制器（Clash API），各端都不开 TCP 端口。连接时双方核对协议版本。
- `KernelBackend` 是通用接口，这里只实现 control.proto 后端。

## 2. 界面

- 组件来自 NSH Elements（`nsh`、`nsh/base`、`nsh/base/plot`、`nsh/mobile`、`nsh/desktop`）。`NavStack`、`SplitView`、`AlertDialog`、桌面 `Menu`、移动端 `TabBar` 用的是系统控件。
- Elements 没有的组件放在 `app/ui/`：设置分组行、空状态、搜索框、角标、二维码、连接按钮与状态胶囊、流量图的坐标轴与图例。
- 外观：`nsh.json` 的 `theme`（浅色 / 深色）由 design 的 `foundations/Foundations.dc.html` 生成；各端设计语言（Liquid Glass、M3 Expressive、Fluent 2、libadwaita）做成 `app/ui/skins/<平台>` 的样式预设。
- 每端只写自己的导航外壳和布局；页面内容区尽量放在 `app/shared`。

## 3. 业务层

`crates/*` 由原桌面版（PySide6）的 Python 逐模块翻译，原版测试一并移植：

| crate | 职责 |
| --- | --- |
| `protocol` | control.proto 生成类型、版本协商 |
| `client` | `KernelBackend` 与各端传输（命名管道、Unix 套接字、NE provider message、Android Binder） |
| `store` | SQLite（新表结构）、备份，以及导入旧版备份文件 |
| `profiles` | 订阅与来源、节点池、分流方案（v1.x 起含覆写、链式出口、组网） |
| `accounts` | 服务商登录、订阅状态、账户与安全外链，客户端由 openweir/openweir 的 OpenAPI（`app.json`、`auth.json`）生成。应用里不购买：不做套餐、订单、钱包，也不放续费、选购等按钮或外链和自动续费开关 |
| `i18n` | 中英文案 |
| `platform` | 凭据库（Keychain、Android Keystore、Windows 凭据管理器、Secret Service）、托盘、开机启动、深链 |
| `nsh-bindings` / `ffi` | 给 TSX / Swift、Kotlin 的薄适配 |

## 4. 宿主层（core/）

在 M1 从原桌面版连同历史导入：engine、admission、control 分发器、Windows/Linux 服务、Apple 扩展的 Go 入口、`apple/Tunnel`、`apple/Manager`。Go 模块路径改为 `github.com/openweir/app-native/core`。新增 Android 入口（c-shared，fd 模式，protect 回调）。

## 5. 待验证（M0）

- macOS：把系统扩展注入 NSH 打出的 .app（NSH 只支持 `PlugIns/` 下的 `.appex`），签名、公证、激活。
- Android：Gradle 宿主 + `nsh.aar` + VpnService + Go `.so`（16 KB 页对齐）。
- Windows / Linux：经管道 / 套接字调通服务；托盘；Windows ARM64、Linux arm64。
- NSH Elements 对 v1 画板的覆盖，以及样式预设的还原度和读屏支持。
- NSH updater 能否升级按机器安装、带系统服务的程序。
