package org.openweir.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager.NameNotFoundException
import android.net.ProxyInfo
import android.net.VpnService
import android.os.*
import openweir.control.v1.Control.*
import org.json.JSONObject
import java.io.File

internal object Core {
    init { System.loadLibrary("openweir") }

    @Volatile var service: VpnService? = null
    @JvmStatic fun protectSocket(fd: Int) = service?.protect(fd) == true
    external fun network(): String
    external fun attach(fd: Int, home: String, includeAll: Boolean): String?
    external fun request(data: ByteArray): ByteArray
    external fun detach()
}

class TunnelService : VpnService() {
    private val thread = HandlerThread("tunnel").apply { start() }
    private val worker = Handler(thread.looper)
    private val settings by lazy { getSharedPreferences("vpn", MODE_PRIVATE) }
    private var tun: ParcelFileDescriptor? = null
    private var subscription = ""
    private var phone = Bundle.EMPTY
    private val messenger = Messenger(Handler(thread.looper) { message ->
        if (message.sendingUid == Process.myUid()) receive(message)
        true
    })

    override fun onBind(intent: Intent) = if (intent.action == CONTROL) messenger.binder else super.onBind(intent)
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY

    private fun receive(message: Message) {
        val data = message.data
        if (message.what == STATUS) {
            phone = data
            if (tun != null && data.getString("phase") == "on") {
                subscription = data.getString("subscription", "")
                startForeground(1, notification("Connected"))
            }
            return
        }
        if (message.what == SETTINGS) {
            val editor = settings.edit()
            for (key in data.keySet()) when (val value = data.get(key)) {
                is Boolean -> editor.putBoolean(key, value)
                is String -> editor.putString(key, value)
                is Int -> editor.putInt(key, value)
                is ArrayList<*> -> editor.putStringSet(key, value.filterIsInstance<String>().toSet())
            }
            editor.apply()
            return
        }
        val request = Request.parseFrom(data.getByteArray(CONTROL))
        val response = try {
            require(request.protocolVersion == VERSION)
            when {
                request.hasStart() && tun == null -> start(request, data)
                request.hasStart() -> reply(request).setEmpty(Empty.getDefaultInstance()).build()
                request.hasStop() -> try {
                    if (tun != null) dispatch(request) else reply(request).setEmpty(Empty.getDefaultInstance()).build()
                } finally { shutdown() }
                request.hasGetStatus() && tun == null -> reply(request).setGetStatus(
                    GetStatusResponse.newBuilder().setState(RunState.RUN_STATE_STOPPED)
                ).build()
                else -> dispatch(request)
            }
        } catch (failure: Exception) {
            if (request.hasStart()) shutdown()
            reply(request).setError(openweir.control.v1.Control.Error.newBuilder()
                .setCode("android_host").setMessage(failure.message ?: "VPN unavailable")).build()
        }
        val answer = Message.obtain().apply {
            this.data = Bundle().apply {
                putByteArray(CONTROL, response.toByteArray())
                putString("subscription", subscription)
            }
        }
        try { message.replyTo.send(answer) } catch (_: RemoteException) { }
    }

    private fun reply(request: Request) = Response.newBuilder().setProtocolVersion(VERSION).setId(request.id)

    private fun dispatch(request: Request): Response {
        val response = Response.parseFrom(Core.request(request.toByteArray()))
        check(response.protocolVersion == VERSION && response.id == request.id)
        return response
    }

    private fun start(request: Request, data: Bundle): Response {
        check(prepare(this) == null) { "VPN permission required" }
        val config = File(filesDir, "config.yaml")
        check(config.length() in 1..(16L shl 20)) { "Missing, empty or oversized files/config.yaml" }
        val ipv6 = settings.getBoolean("ipv6", true)
        val all = settings.getBoolean("includeAll", false)
        val mode = when (data.getString("mode", settings.getString("mode", "smart"))) {
            "direct" -> "direct"
            "global" -> "global"
            else -> "rule"
        }
        val level = settings.getString("level", "info")
        val port = settings.getInt("localPort", 1082)
        val patch = buildString {
            appendLine("ipv6: $ipv6\ndns: {ipv6: $ipv6}\nlog-level: $level\nmode: $mode")
            appendLine("keep-alive-interval: ${settings.getInt("keepAlive", 30)}")
            appendLine("tun: {udp-timeout: ${settings.getInt("udpTimeout", 30)}}")
            val quic = settings.getBoolean("blockQuic", false)
            val direct = !settings.getBoolean("forward", true)
            val ports = settings.getString("udpPorts", "").orEmpty().replace(" ", "").replace(',', '/')
            if (quic || direct || ports.isNotEmpty()) appendLine("prepend-rules:")
            if (ports.isNotEmpty()) {
                require(ports.matches(Regex("[0-9]{1,5}(-[0-9]{1,5})?(/[0-9]{1,5}(-[0-9]{1,5})?){0,27}"))) {
                    "Invalid UDP port list"
                }
                appendLine("  - AND,((NETWORK,UDP),(NOT,((DST-PORT,$ports)))),REJECT")
            }
            if (quic) appendLine("  - AND,((NETWORK,UDP),(DST-PORT,443)),REJECT")
            if (direct) appendLine("  - NETWORK,UDP,DIRECT")
        }
        val start = request.start.toBuilder().setConfigYaml(config.readText())
            .addOverrides(patch)
            .setOptions(RunOptions.newBuilder().setTunEnabled(true)
                .setMixedPort(port))
        val command = request.toBuilder().setStart(start).build()
        check(command.serializedSize <= 16 shl 20) { "Configuration too large" }
        val network = JSONObject(Core.network())
        val builder = Builder().setSession("OpenWeir").setMtu(network.getInt("mtu"))
            .addAddress(network.getString("ipv4_address"), network.getInt("ipv4_prefix_length"))
            .addDnsServer(network.getString("dns_server"))
        if (ipv6) builder.addAddress(network.getString("ipv6_address"), network.getInt("ipv6_prefix_length"))
        if (settings.getBoolean("compat", false)) {
            check(Build.VERSION.SDK_INT >= 29 && port > 0 && !all) { "Proxy mode requires Android 10+, a local port and Include All off" }
            builder.setHttpProxy(ProxyInfo.buildDirectProxy("127.0.0.1", port))
            builder.addRoute(network.getString("dns_server"), 32)
        } else builder.routeTraffic(ipv6, settings.getBoolean("excludeLocal", true))
        builder.applyAppPolicy()
        startForegroundService(Intent(this, TunnelService::class.java))
        startForeground(1, notification("Connecting"))
        val descriptor = checkNotNull(builder.establish()) { "VPN permission revoked" }
        tun = descriptor
        Core.service = this
        Core.attach(descriptor.fd, File(filesDir, "core").path, all)?.let { error(it) }
        val response = dispatch(command)
        if (response.hasError()) shutdown() else {
            subscription = data.getString("subscription", phone.getString("subscription", ""))
            startForeground(1, notification("Connected"))
        }
        return response
    }

    private fun Builder.applyAppPolicy() {
        val mode = settings.getString("perAppMode", "all")
        if (mode != "only" && mode != "except") return
        for (id in settings.getStringSet("perAppPackages", null).orEmpty()) {
            if (id == packageName) continue
            try {
                if (mode == "only") addAllowedApplication(id) else addDisallowedApplication(id)
            } catch (_: NameNotFoundException) { continue }
        }
    }

    private fun notification(text: String, ongoing: Boolean = true): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("vpn", "VPN", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "vpn").setContentTitle("OpenWeir").setContentText(text)
            .setContentIntent(open).setSmallIcon(R.drawable.tunnel).setOngoing(ongoing).apply {
                if (ongoing && phone.getBoolean("live") && phone.getString("phase") == "on") {
                    setSubText(listOf("region", "node").map { phone.getString(it, "") }.filter { it.isNotEmpty() }.joinToString(" · "))
                    val since = phone.getLong("since")
                    if (since > 0) setWhen(since).setUsesChronometer(true)
                }
            }.build()
    }

    private fun shutdown() {
        tun?.use {
            Core.detach()
            Core.service = null
        }
        tun = null
        subscription = ""
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        worker.post {
            if (tun != null && settings.getBoolean("guard", true) && level in TRIM_MEMORY_RUNNING_LOW..TRIM_MEMORY_RUNNING_CRITICAL) {
                if (level == TRIM_MEMORY_RUNNING_CRITICAL) dispatch(command().setCloseAllConnections(CloseAllConnectionsRequest.getDefaultInstance()).build())
                dispatch(command().setFlushDnsCache(FlushDNSCacheRequest.getDefaultInstance()).build())
            }
        }
    }

    override fun onRevoke() {
        worker.post {
            if (tun != null && settings.getBoolean("notifyDisconnect", true)) {
                getSystemService(NotificationManager::class.java).notify(2, notification("VPN permission revoked", false))
            }
            shutdown()
        }
    }

    override fun onDestroy() {
        worker.post { if (tun != null) shutdown() }
        thread.quitSafely()
        super.onDestroy()
    }
}
