# 内核验收

`qualify` 通过本机 SOCKS5 端口测量内核，与内核的实现语言无关：任何能开本地 SOCKS5 端口的内核都能用同一套对端、指标和检查，各自维护预算与基线。测试只用临时证书和假凭据，不需要公网或 root。

## 1. 运行

Go 内核在仓库根目录运行：

```sh
core/qualify/run.sh                          # 全部协议，对照 budgets.json 和 baseline.json
core/qualify/run.sh -protocols ss,hy2        # 只测部分协议
core/qualify/run.sh -quick                   # CI 用：只测零延迟，对照 budgets-ci.json
core/qualify/run.sh -update-baseline openweir-v1.0.3
```

脚本依次完成以下步骤，然后把结果复制到 `core/qualify/results.jsonl`：

1. 构建 `qualify` 和引擎测试；
2. 启动对端：`qualify peer`，43 个协议服务端，前面各挂一个中继；
3. 运行 `TestQualifyGoKernel`：每个协议的每种网络条件单独启动一个子进程，引擎启动后调用 `qualify measure`；
4. 运行 `TestQualifyTUN`；
5. 调用 `qualify check`。

其他内核按同样步骤接入：启动 `qualify peer`；按 `proxies.yaml` 为每个协议的每种网络条件启动内核并开 SOCKS5 端口；调用 `qualify measure -kernel 名字 -pid 内核进程 -conditions 条件名`（同一协议从第二次起加 `-conditions-only`）；最后用自己的预算和基线运行 `qualify check`。

`measure` 和 `load` 只设置和重置所测协议的中继。并行测试同一协议的不同内核或网络条件时，每个任务要单独启动 `qualify peer`，使用独立目录和结果文件。同一对端的同名协议共用一个中继和计数器。

路由、DNS、健康检查、重载、冷启动和崩溃恢复是普通测试，不需要对端：Go 侧在 `core/internal/engine/qualify_routing_test.go`，用例在 `core/qualify/routing-cases.json`，其他内核可以复用同一份用例。

Go 测试中，冷启动、崩溃恢复、节点切换、重载和加载大型配置的时间预算按进程 CPU 时间（用户态与内核态之和）计算。等待节点切换的超时和网络读写超时仍按实际经过的时间计算。

### 并发传输时的内存占用

启动对端和内核后，用 `qualify load` 测量内核进程空闲时、并发传输期间（每 100 ms 采样取峰值）和连接关闭 1 秒后的内存占用，同时记录线程数、成功连接数和总吞吐量。下例用 8 条连接各下载 5 秒，结果以 `load-down8` 追加到文件。改用 `-dir up` 可测上传。`-hosts` 中的域名按连接轮流使用，只影响内核选路。

```sh
qualify load -peer ./peer -proxy 127.0.0.1:1080 -pid "$KERNEL_PID" -kernel go -protocol ss \
  -hosts a.qualify.test,b.qualify.test -conns 8 -condition rtt50 -seconds 5 \
  -dir down -label down8 -out load.jsonl
```

## 2. 指标

中继按条件模拟三种往返延迟：0、50、200 ms。每种条件下都重新启动内核，避免复用连接时把上一种 RTT 下的拥塞控制状态和窗口大小带入下一次测量。中继不限速：UDP 数据报只加延迟；TCP 由中继在本机收发，每个方向最多有 1 Gbps × RTT 的数据在途，所以 TCP 承载协议在 50 和 200 ms 下的上限约为 2 Gbps，测到的是协议自身的窗口（多路复用、HTTP/2、QUIC），不是系统 TCP 的窗口。1% 丢包只用于 UDP 承载的协议：用户态 TCP 中继无法丢 TCP 包，TCP 承载协议的丢包条件标为 `tcp-loss-needs-os-netem`。

| 组 | 指标 |
|---|---|
| 传输与吞吐 | `down_mbps` / `up_mbps`（单连接）、`down4_mbps` / `up4_mbps`（四连接）、`udp_mbps`、`udp_loss_pct`、`udp_rtt_us_p50`、`rtt_us_p50` / `p99`、`added_latency_us_p50` |
| 建连 | `setup_ms_p50` / `p99`、`handshake_rtts`（200 ms 下首字节所需往返数）、`handshake_bytes`（冷连接回显一字节的线上字节数）、`half_close`（仅记录） |
| 资源与开销 | `rss_idle_mib`、`rss_load_mib`、`threads_idle` / `threads_load`、`cpu_pct_per_100mbps`、`rss_per_conn_kib`、`leak_rss_mib`、`leak_threads`、`wire_overhead_down_pct` / `up_pct`；Go 另有 `goroutines_idle`、`goroutines_leak` |

吞吐测试在零延迟下发送 3 秒，有延迟时发送 5 秒，`-quick` 发送 1 秒。UDP 以 200 Mbps 匀速发送，`-quick` 只发 20 Mbps，用于检查通路丢包。

上传时目标端每 20 毫秒回报累计收包字节数。发送端按已确认的平均速率限制每条连接的待确认数据，起始值为 32 KiB，上限为 64 MiB。首秒允许最多约 4 秒的数据在途，之后按约 1 秒控制。发送结束后仍须在原有的 10 秒宽限期内确认全部字节。吞吐按确认字节数和包含等待回执的总时长计算。确认数倒退、超过发送量或回执不完整都会报错。对比上传速度时，两侧应使用同一版本的测速工具。

资源测试每条连接先交换一个字节，采样后再交换第二个字节，由目标端主动结束会话。这样上一轮连接无需等待代理的半关闭超时就能释放。探针出错仍会记录失败。`half_close` 单独测试关闭写方向后能否收到回复，只记录结果，不设预算。

在 M4 上，UDP 中继大约能转发 2 Gbps，高于这里测到的所有 QUIC 结果。UDP 吞吐若超过这个量级，就是中继先饱和。

QUIC 类协议的下载速度受服务端拥塞控制和客户端接收窗口影响。`hy2` 和 `hy2-obfs` 节点省略带宽，两端当前内核在这种情况下默认向服务端声明 100 Mbps 下载。`hy2-brutal` 显式声明上下行各 500 Mbps，适合对比长往返延迟下的流控窗口。

## 3. 预算与基线

Go 内核用 `core/qualify/`。

- `budgets.json`：按指标和条件设绝对门槛，每项写明理由。`*` 匹配任意条件。协议类可以按条件覆盖：没覆盖的条件仍用通用门槛。
- `budgets-ci.json`：只放与机器无关的指标，即握手字节、线上开销、goroutine 增长和 UDP 丢包。`-quick` 时不对照基线。
- `baseline.json`：在当前发布版本上测得的完整结果，记录版本、机器和日期。变化同时超过相对容差和单位下限时，才判为退化或改善。`_mbps` 和 `half_close` 越高越好，其余越低越好。

`check` 输出 Markdown 表格。出现 `fail`、`error` 或 `regressed` 时，退出码为 1。只有在同一台机器上确认结果完整后，才更新基线。

## 4. 只能在真机上测的项

以下结果取决于平台，回环测不出来。每台设备都用真实订阅里的一个 hy2 节点和一个 AnyTLS 节点。同时准备一个参照：同一节点在其他客户端里的速度，或不经代理时线路本身的速度。

- **Windows（Go 内核）**
  - 固定同一台设备、节点、下载地址和时间段，先测直连，再分别只开系统代理、只开 TUN。TUN 分别用 mips、gvisor、system，保持「仅 IPv4」。每组重复 3 次，记录 Mbps 中位数、MTU、内核版本和超时次数。
  - 如果只有 TUN 慢，固定协议栈后单独对比 MTU。若系统代理也慢，用同一节点和参照客户端核对。内存模拟的 Wintun 测试覆盖数据路径，实际驱动、网卡和线路仍需在 Windows 上验证。
  - TUN 模式下载 60 s 期间，在任务管理器「详细信息」页记录 openweir-service 的 CPU % 和内存。
  - 开着 TUN 睡眠 10 分钟后唤醒，记录多久能打开网页。
- **Android（Go 内核）**
  - 分别在 Wi-Fi 和蜂窝网络下测速。
  - 空闲时和下载时各运行一次 `adb shell dumpsys meminfo <包名>:vpn`。
  - 下载时用 `adb shell top -p <pid>` 记录 CPU %。
  - 熄屏 30 分钟后运行 `adb shell dumpsys batterystats --charged <包名>`。
- **路由器（Go 内核）**
  - 局域网设备经各节点下载时，用 `top` 记录 mihomo 的 CPU %。
  - 空闲和负载时各读一次 `/proc/<pid>/status` 的 `VmRSS`、`Threads`。
- **iPhone**
  - 在 Xcode → Debug → Attach to Process 中选择网络扩展，用内存仪表记录三种场景：空闲、测速中、浏览器开多个标签页。上限约 50 MiB，预算为空闲 ≤ 25 MiB、负载 ≤ 40 MiB。
  - 熄屏 10 分钟，用 Instruments 记录唤醒次数和 CPU 时间。
  - 熄屏 10 分钟后解锁，记录多久能打开网页。
- **macOS（Go 内核）**：经 utun 的 TUN 吞吐。回环测试的 TUN 只用模拟设备。
- **Linux（需 root）**：TCP 承载协议的丢包，用 `tc qdisc add dev lo root netem delay 25ms loss 1%`。
