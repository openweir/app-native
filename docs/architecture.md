# 架构

本文面向开发者，说明 app-native 的分层、各端宿主和控制面。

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

- 组件来自 NSH Elements（`nsh`、`nsh/base`、`nsh/base/plot`、`nsh/mobile`、`nsh/desktop`）。`NavStack`、`AlertDialog`、桌面 `Menu`、移动端 `TabBar` 用的是系统控件。
- Elements 没有的组件放在 `app/ui/`：桌面三端共用的控件（`Desktop*.tsx`，按运行的系统画出 macOS、Windows 11、GNOME 的样子），手机的控件（`Mobile.tsx`，Android 上交给 `Material.tsx` 画），以及连接按钮与状态、旗帜、反馈等。
- 外观：四份 `nsh.json` 的 `theme`（浅色 / 深色）手工维护，没有生成脚本；各端设计语言（Liquid Glass、M3 Expressive、Fluent 2、libadwaita）由上面的控件画出，`app/ui/skins/<平台>` 是各端的尺寸预设。
- 每端只写自己的导航外壳和布局；页面内容区尽量放在 `app/shared`。

## 3. 业务层

`crates/*` 构成五端共用的 Rust 业务层 workspace：

| crate | 职责 |
| --- | --- |
| `product` | 产品标识（由 `product.json` 生成）与 HTTP 客户端名 |
| `protocol` | control.proto 生成类型、分帧、版本协商 |
| `client` | `KernelBackend` 与各端传输（命名管道、Unix 套接字、NE provider message、Android 宿主注入的消息通道） |
| `net` | 有上限的网络请求、镜像选择、资源校验、本机 IP 所在地 |
| `store` | SQLite 存储、设置与凭据边界 |
| `profiles` | 订阅与来源、节点池、分流方案（含覆写、链式出口、组网）、账号编排 |
| `api-pow` | 与服务端同源的内置人机验证核心及协议测试向量 |
| `accounts` | 无状态的服务商 API 客户端：登录、订阅状态、账户与安全外链、服务商目录与标志。应用里不购买 |
| `backup` | 备份快照与自动备份：文件、iCloud、Google Drive；不导入旧版备份 |
| `i18n` | 错误、状态、托盘、内置组名和格式的 10 种语言文案（`<语言>-<地区>.ftl`，如 `zh-CN.ftl`，键与 `en-US.ftl` 一致）；界面文案在 `app/shared/strings`：中英写在源码里，其余 8 种在 `locales/<语言>-<地区>.ts`，以英文原文为键 |
| `platform` | 凭据库（Keychain、Android Keystore、Windows 凭据管理器、Secret Service）、托盘、开机启动、深链与文件关联、提权、单实例 |
| `app` | 组合根：nsh-bindings 与 ffi 共用的服务 |
| `nsh-bindings` / `ffi` | 给 TSX / Swift、Kotlin 的薄适配 |
| `testkit` | 只在测试里用的假内核、时钟与服务商 |
| `xtask` | 打包与发版用的 `cargo xtask`，见 [packaging/README.md](../packaging/README.md) |

### 服务商人机验证

五个原生端从 `GET /api/v1/app/captcha` 获取场景和展示方式。密码登录使用 `sign_in`，登录邮件发码使用 `send_code`。未启用的场景直接提交。输入已收到的邮件验证码和两步验证无需重复验证。

以 Rust API 的 `openapi/app.json`、`openapi/auth.json` 和 `openapi/captcha.json` 为准。关闭所有场景时服务端返回空的 `scenes` 数组和有效的 `presentation`。配置缺失、格式异常或服务不可用时，客户端提示错误。原生端无需下载脚本或 WebAssembly。

`invisible` 在登录表单准备好时开始一次后台验证。`widget` 在用户点击后计算。请求挑战和兑换凭证只访问当前服务商，最多并行执行四项计算。退出登录页或更换服务商时取消未完成的工作。凭证只保存在登录流程的内存中，随一次请求发送，失败后也不复用。

`crates/api-pow/src/lib.rs` 与 API 仓库的 `crates/pow/src/lib.rs` 同步。更新时比对两个文件，并用 `cargo test --locked -p api-pow -p accounts` 验证协议。已支持的三档难度可由服务端直接切换。变更算法、参数范围或协议时，需要同步客户端并安排兼容期。

会话只使用 `Set-Auth-Token` 返回的签名凭证。两步验证要求服务端明确提供 `totp`，校验时只带本次登录的两步验证 Cookie。账户订阅按 `subscriptionAccess` 选择下载方式，重置时间取自服务端的 `nextResetAt`。

## 4. 宿主层（core/）

`core/` 是独立的 Go 模块（`github.com/openweir/app-native/core`），包含 engine、admission、control 分发器、Windows/Linux 系统服务，以及 Apple 扩展和 Android（c-shared，fd 模式，`protect()` 回调）的入口；macOS 的系统扩展与管理库位于 `apple/Tunnel` 和 `apple/Manager`，Android 的 VpnService 位于 `android/`。
