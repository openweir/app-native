package org.openweir.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager.NameNotFoundException
import android.net.ProxyInfo
import android.net.VpnService
import android.os.*
import openweir.control.v1.Control.*
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

private fun rate(bytesPerSecond: Long): String {
    var value = bytesPerSecond.coerceAtLeast(0) / 1024.0
    var unit = 'K'
    if (value.roundToInt() >= 1000) {
        value /= 1024
        unit = 'M'
    }
    val tenths = (value * 10).roundToInt()
    val number = when {
        tenths == 0 -> "0"
        value < 10 -> if (tenths == 100) "10" else "${tenths / 10}.${tenths % 10}"
        else -> value.roundToInt().coerceAtMost(9999).toString()
    }
    return "$number ${unit}B/s"
}

internal object Core {
    init { System.loadLibrary("openweir") }

    @Volatile var service: VpnService? = null
    @JvmStatic fun protectSocket(fd: Int) = service?.protect(fd) == true
    external fun network(): String
    external fun attach(fd: Int, home: String, includeAll: Boolean): String?
    external fun request(data: ByteArray): ByteArray
    external fun detach()
}

// Android may revoke a VPN on a Binder thread while a new connect is already
// queued on our worker. Whichever worker task runs first must release the old
// descriptor. A late cleanup must never close the new tunnel.
internal class VpnHandoff(private val release: () -> Unit) {
    private val revoked = AtomicBoolean()

    fun revoke(post: (() -> Unit) -> Unit) {
        revoked.set(true)
        post(::drain)
    }

    fun drain() {
        if (revoked.getAndSet(false)) release()
    }
}

class TunnelService : VpnService() {
    private val thread = HandlerThread("tunnel").apply { start() }
    private val worker = Handler(thread.looper)
    private val settings by lazy { getSharedPreferences("vpn", MODE_PRIVATE) }
    private var tun: ParcelFileDescriptor? = null
    private val handoff = VpnHandoff(::releaseRevokedTunnel)
    private var phone = Bundle.EMPTY
    private val messenger = Messenger(Handler(thread.looper) { message ->
        if (message.sendingUid == Process.myUid()) receive(message)
        true
    })

    override fun onBind(intent: Intent) = if (intent.action == CONTROL) messenger.binder else super.onBind(intent)
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int) = START_NOT_STICKY

    private fun receive(message: Message) {
        handoff.drain()
        if (message.what == PERMISSION) {
            val reply = Message.obtain().apply { arg1 = if (settings.getBoolean("permission", false)) 1 else 0 }
            try { message.replyTo?.send(reply) } catch (_: RemoteException) {}
            return
        }
        val data = message.data
        if (message.what == STATUS) {
            phone = data
            if (tunnelOn) connected() else stopMeter()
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
        val socket = data.getParcelable<ParcelFileDescriptor>(CONTROL) ?: return
        val operation = data.getString("operation")
        var preparing = false
        try {
            socket.transfer(data.getLong("deadline")) { input, output ->
                val bytes = input.frame(21 shl 20)
                val reply = when (operation) {
                    "prepare" -> {
                        if (tun == null) {
                            preparing = true
                            prepareTunnel(JSONObject(bytes.decodeToString()))
                        }
                        byteArrayOf(1)
                    }
                    "attached" -> if (tun == null) byteArrayOf() else byteArrayOf(1)
                    "stop" -> {
                        try {
                            if (tun != null) dispatch(command().setStop(StopRequest.getDefaultInstance()).build())
                        } finally { shutdown() }
                        byteArrayOf(1)
                    }
                    "request" -> if (tun == null) byteArrayOf() else {
                        val request = Request.parseFrom(bytes)
                        require(request.protocolVersion == VERSION)
                        val response = dispatch(withNetworkSettings(request))
                        if (request.hasStart() && !response.hasError()) connected()
                        response.toByteArray()
                    }
                    else -> error("Unknown operation")
                }
                output.frame(reply)
            }
        } catch (failure: Exception) {
            if (preparing) shutdown()
            android.util.Log.w("TunnelService", "Control operation failed: $operation", failure)
        }
    }

    private fun dispatch(request: Request): Response {
        val response = Response.parseFrom(Core.request(request.toByteArray()))
        check(response.protocolVersion == VERSION && response.id == request.id)
        return response
    }

    private fun withNetworkSettings(request: Request): Request {
        if (!request.hasStart() && !request.hasReload()) return request
        val level = settings.getString("level", "info")
        val patch = buildString {
            appendLine("log-level: $level")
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
        val port = settings.getInt("localPort", 1082)
        val updated = request.toBuilder()
        if (request.hasStart()) {
            updated.setStart(request.start.toBuilder().addOverrides(patch)
                .setOptions(request.start.options.toBuilder().setMixedPort(port)))
        } else {
            updated.setReload(request.reload.toBuilder().addOverrides(patch)
                .setOptions(request.reload.options.toBuilder().setMixedPort(port)))
        }
        return updated.build()
    }

    private fun prepareTunnel(options: JSONObject) {
        // The host already prepared the VPN for this user request. establish()
        // atomically checks ownership without taking it back after a revocation.
        val all = options.getBoolean("includeAll") || settings.getBoolean("includeAll", false)
        val port = settings.getInt("localPort", 1082)
        val network = JSONObject(Core.network())
        val builder = Builder().setSession("OpenWeir").setMtu(network.getInt("mtu"))
            .addAddress(network.getString("ipv4_address"), network.getInt("ipv4_prefix_length"))
            .addDnsServer(network.getString("dns_server"))
            .addAddress(network.getString("ipv6_address"), network.getInt("ipv6_prefix_length"))
        // From Android 10 a VPN counts as metered unless it says otherwise, and apps then hold back large transfers.
        if (Build.VERSION.SDK_INT >= 29) builder.setMetered(false)
        val compat = settings.getBoolean("compat", false)
        if (compat) {
            check(Build.VERSION.SDK_INT >= 29 && port > 0 && !all) { "Proxy mode requires Android 10+, a local port and Include All off" }
            builder.setHttpProxy(ProxyInfo.buildDirectProxy("127.0.0.1", port))
            builder.addRoute(network.getString("dns_server"), 32)
        }
        builder.routeTraffic(settings.getBoolean("excludeLocal", true), routeIPv4 = !compat)
        builder.applyAppPolicy(options)
        startForegroundService(Intent(this, TunnelService::class.java))
        startForeground(1, notification("Connecting"))
        val descriptor = checkNotNull(builder.establish()) { "VPN permission revoked" }
        tun = descriptor
        settings.edit().putBoolean("permission", true).apply()
        Core.service = this
        Core.attach(descriptor.fd, File(filesDir, "core").path, all)?.let { error(it) }
    }

    private fun Builder.applyAppPolicy(options: JSONObject) {
        val mode = options.getString("mode")
        if (mode != "only" && mode != "except") return
        val packages = options.getJSONArray("packages")
        for (index in 0 until packages.length()) {
            val id = packages.getString(index)
            if (id == packageName) continue
            try {
                if (mode == "only") addAllowedApplication(id) else addDisallowedApplication(id)
            } catch (_: NameNotFoundException) { continue }
        }
    }

    private val tunnelOn get() = tun != null && phone.getString("phase") == "on"
    private var content = "Connected"
    private var watchingScreen = false
    private var metering = false
    private var subscription: Long? = null
    private var quiet = 0
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) stopMeter() else updateMeter()
        }
    }

    private fun connected() {
        if (!watchingScreen) {
            val filter = IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) }
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, null, worker, Context.RECEIVER_NOT_EXPORTED)
            else registerReceiver(screen, filter, null, worker)
            watchingScreen = true
        }
        updateMeter()
        startForeground(1, notification(content))
    }

    private fun updateMeter() {
        if (!tunnelOn || !phone.getBoolean("live") || getSystemService(PowerManager::class.java)?.isInteractive != true) {
            stopMeter()
        } else if (!metering) {
            metering = true
            tick.run()
        }
    }

    private fun show(text: String) {
        if (content == text) return
        content = text
        if (tunnelOn) getSystemService(NotificationManager::class.java).notify(1, notification(text))
    }

    private fun unsubscribe() {
        val id = subscription ?: return
        subscription = null
        runCatching { dispatch(command().setUnsubscribe(UnsubscribeRequest.newBuilder().setSubscriptionId(id)).build()) }
    }

    private fun stopMeter(shuttingDown: Boolean = false) {
        metering = false
        worker.removeCallbacks(tick)
        unsubscribe()
        quiet = 0
        if (shuttingDown) content = "Connected" else show("Connected")
    }

    private val tick = object : Runnable {
        override fun run() {
            runCatching { sample() }.onFailure {
                unsubscribe()
                quiet = 0
                show("Connected")
            }
            worker.postDelayed(this, if (quiet >= 5) 5000L else 1000L)
        }
    }

    private fun sample() {
        val id = subscription
        if (id == null) {
            val response = dispatch(command().setSubscribeTraffic(SubscribeTrafficRequest.getDefaultInstance()).build())
            check(response.hasSubscribe())
            subscription = response.subscribe.subscriptionId
            return
        }
        val response = dispatch(command().setPollEvents(PollEventsRequest.newBuilder().setSubscriptionId(id)).build())
        check(response.hasPollEvents())
        val traffic = response.pollEvents.eventsList.lastOrNull { it.hasTraffic() }?.traffic ?: return
        val down = traffic.downBytesPerSecond
        val up = traffic.upBytesPerSecond
        quiet = if (down <= 0 && up <= 0) quiet + 1 else 0
        show("↓ ${rate(down)} · ↑ ${rate(up)}")
    }

    private fun notification(text: String, ongoing: Boolean = true): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("vpn", "VPN", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "vpn").setContentTitle("OpenWeir").setContentText(text)
            .setContentIntent(open).setSmallIcon(R.drawable.mark).setColor(0xFF365FF5.toInt()).setOngoing(ongoing).apply {
                if (ongoing) setOnlyAlertOnce(true)
                if (ongoing && phone.getBoolean("live") && phone.getString("phase") == "on") {
                    setSubText(listOf("region", "node").map { phone.getString(it, "") }.filter { it.isNotEmpty() }.joinToString(" · "))
                    val since = phone.getLong("since")
                    if (since > 0) setWhen(since).setUsesChronometer(true)
                }
            }.build()
    }

    private fun shutdown() {
        if (watchingScreen) {
            unregisterReceiver(screen)
            watchingScreen = false
        }
        stopMeter(shuttingDown = true)
        tun?.use {
            Core.detach()
            Core.service = null
        }
        tun = null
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
        handoff.revoke { worker.post(it) }
    }

    private fun releaseRevokedTunnel() {
        settings.edit().putBoolean("permission", false).apply()
        try {
            if (tun != null && settings.getBoolean("notifyDisconnect", true)) {
                getSystemService(NotificationManager::class.java).notify(2, notification("VPN permission revoked", false))
            }
        } finally {
            shutdown()
        }
    }

    override fun onDestroy() {
        worker.post { if (tun != null) shutdown() }
        thread.quitSafely()
        super.onDestroy()
    }
}
