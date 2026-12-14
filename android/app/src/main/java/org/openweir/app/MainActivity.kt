package org.openweir.app

import android.app.Activity
import android.app.StatusBarManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.drawable.Icon
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Log
import android.view.View
import android.widget.Toast
import com.longbridge.nsh.NshView
import openweir.control.v1.Control.Mode
import kotlin.concurrent.thread

private const val VPN_PERMISSION = 2

open class MainActivity : Activity() {
    private lateinit var nsh: NshView
    private val channel = ControlChannel(this, ::sync, ::failed)
    private var phase: String? = null
    private var mode = "smart"
    private var subscription = ""
    private var running = false
    private var consent = false
    private var permissionPending = false
    private var desired = false
    private var tileStart = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        tileStart = this is TileConsentActivity && state == null
        consent = state?.getBoolean("consent") == true
        permissionPending = state?.getBoolean("permissionPending") == true
        desired = state?.getBoolean("desired") == true
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        else window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        nsh = NshView(this)
        nsh.setErrorListener { Log.e("NSH", it) }
        nsh.handle("tunnel-settings") { value, _ ->
            val options = value as Map<*, *>
            val proxy = options["proxy"] as? Map<*, *>
            val tcp = options["tcp"] as? Map<*, *>
            val udp = options["udp"] as? Map<*, *>
            channel.settings(Bundle().apply {
                for (key in listOf("ipv6", "excludeLocal", "includeAll", "notifyDisconnect")) {
                    (options[key] as? Boolean)?.let { putBoolean(key, it) }
                }
                val port = (proxy?.get("localPort") as? Number)?.toInt() ?: 0
                putInt("localPort", if (port in 1..65535) port else 0)
                putBoolean("compat", proxy?.get("compat") == true)
                putBoolean("forward", udp?.get("forward") != false)
                putBoolean("blockQuic", udp?.get("blockQuic") == true)
                putString("udpPorts", (udp?.get("ports") as? String).orEmpty().trim())
                putInt("udpTimeout", (udp?.get("timeout") as? Number)?.toInt() ?: 30)
                putInt("keepAlive", (tcp?.get("keepAlive") as? Number)?.toInt() ?: 30)
            })
        }
        nsh.handle("diagnostics-settings") { value, _ ->
            val options = value as Map<*, *>
            channel.settings(Bundle().apply {
                putBoolean("guard", options["guard"] != false)
                val level = options["level"] as? String
                if (level in listOf("debug", "info", "warning", "error")) putString("level", level)
            })
        }
        nsh.handle("vpn-permission") { _, _ ->
            val intent = VpnService.prepare(this)
            if (intent == null) reportPermission(true)
            else if (!consent && !permissionPending) {
                permissionPending = true
                startActivityForResult(intent, VPN_PERMISSION)
            }
        }
        nsh.handle("vpn-settings") { _, _ ->
            try {
                startActivity(Intent(Settings.ACTION_VPN_SETTINGS))
            } catch (_: ActivityNotFoundException) {
                startActivity(Intent(Settings.ACTION_WIRELESS_SETTINGS))
            }
        }
        nsh.handle("qs-tile") { _, _ -> requestTile() }
        nsh.handle("per-app") { value, _ ->
            val options = value as Map<*, *>
            val apps = (options["apps"] as List<*>).filterIsInstance<String>() - packageName
            channel.settings(Bundle().apply {
                putString("perAppMode", options["mode"] as String)
                putStringArrayList("perAppPackages", ArrayList(apps))
            })
        }
        nsh.handle("installed-apps") { _, reply ->
            thread {
                val result = runCatching { installedApps() }
                runOnUiThread {
                    if (!isDestroyed) result.fold({ reply.resolve(it) }, { reply.reject("Cannot list installed apps") })
                }
            }
        }
        nsh.handle("status") { data, _ -> posted(data as Map<*, *>) }
        setContentView(nsh)
        if (BuildConfig.NSH_DEV) nsh.connectDevServer("ws://127.0.0.1:8790/ws")
        else nsh.loadAssetBundle("nsh")
    }

    private fun installedApps(): List<Map<String, Any>> {
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val systemFlags = ApplicationInfo.FLAG_SYSTEM or ApplicationInfo.FLAG_UPDATED_SYSTEM_APP
        return packageManager.queryIntentActivities(launcher, 0)
            .map { it.activityInfo.applicationInfo }
            .filterNot { it.packageName == packageName }
            .distinctBy { it.packageName }
            .map { app -> mapOf("id" to app.packageName, "name" to app.loadLabel(packageManager).toString(),
                "system" to (app.flags and systemFlags != 0)) }
    }

    private fun requestTile() {
        fun report(result: String) {
            if (!isDestroyed) nsh.send("qs-tile", mapOf("result" to result))
        }
        if (Build.VERSION.SDK_INT < 33) return report("unsupported")
        val manager = getSystemService(StatusBarManager::class.java) ?: return report("failed")
        try {
            manager.requestAddTileService(ComponentName(this, TunnelTile::class.java), "OpenWeir",
                Icon.createWithResource(this, R.drawable.tunnel), mainExecutor) { code ->
                report(when (code) {
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED -> "added"
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED -> "present"
                    StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_NOT_ADDED -> "dismissed"
                    else -> "failed"
                })
            }
        } catch (_: SecurityException) { report("failed") }
    }

    private fun posted(data: Map<*, *>) {
        val previous = phase
        phase = data["phase"] as? String
        val oldMode = mode
        mode = data["mode"] as? String ?: "smart"
        subscription = data["subscription"] as? String ?: ""
        channel.report(Bundle().apply {
            for (key in listOf("phase", "mode", "region", "node", "subscription")) {
                putString(key, (data[key] as? String)?.take(256))
            }
            putLong("since", (data["since"] as? Number)?.toLong() ?: 0L)
            putBoolean("live", data["live"] == true)
        })
        if (previous != phase) when (phase) {
            "connecting" -> {
                desired = true
                if (!running) prepareVpn()
            }
            "disconnecting", "off", "failed" -> if (previous != null && desired) {
                desired = false
                channel.stop()
            }
        }
        if (mode != oldMode) {
            channel.settings(Bundle().apply { putString("mode", mode) })
            if (running || desired && !consent) channel.mode(when (mode) {
                "global" -> Mode.MODE_GLOBAL
                "direct" -> Mode.MODE_DIRECT
                else -> Mode.MODE_RULE
            })
        }
        // The page's first status means its listeners exist; onResume's report may have come before the page loaded.
        if (previous == null) reportPermission(VpnService.prepare(this) == null)
        if (previous == null && tileStart) {
            tileStart = false
            action("connect")
        }
    }

    private fun prepareVpn() {
        if (consent) return
        if (permissionPending) {
            consent = true
            return
        }
        val intent = VpnService.prepare(this)
        if (intent == null) startIfWanted() else {
            consent = true
            startActivityForResult(intent, 1)
        }
    }

    private fun startIfWanted() {
        if (desired) channel.start(Bundle().apply {
            putString("mode", mode)
            putString("subscription", subscription)
        })
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 1 && requestCode != VPN_PERMISSION) return
        permissionPending = false
        reportPermission(resultCode == RESULT_OK)
        if (consent) {
            consent = false
            if (resultCode == RESULT_OK) startIfWanted() else failed("VPN permission denied")
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("consent", consent)
        outState.putBoolean("permissionPending", permissionPending)
        outState.putBoolean("desired", desired)
        super.onSaveInstanceState(outState)
    }

    private fun action(name: String) { nsh.send("tunnel-action", mapOf("action" to name)) }

    private fun sync(active: Boolean, current: Mode, title: String) {
        running = active
        if (consent) return
        desired = active
        val on = phase == "connecting" || phase == "on"
        if (active) {
            val actual = when (current) {
                Mode.MODE_GLOBAL -> "global"
                Mode.MODE_DIRECT -> "direct"
                else -> "smart"
            }
            if (actual != mode) nsh.send("set-mode", mapOf("mode" to actual))
            if (title.isNotEmpty() && title != subscription) nsh.send("use-subscription", mapOf("title" to title))
            if (!on && phase != "disconnecting") {
                action("connect")
            }
        } else if (on) action("disconnect")
    }

    private fun failed(reason: String) {
        running = false
        desired = false
        Toast.makeText(this, reason, Toast.LENGTH_LONG).show()
        action("disconnect")
    }

    private fun reportPermission(allowed: Boolean) {
        nsh.send("vpn-permission", mapOf("state" to if (allowed) "allowed" else "denied"))
    }

    override fun onResume() {
        super.onResume()
        reportPermission(VpnService.prepare(this) == null)
    }

    override fun onStart() { super.onStart(); channel.bind() }
    override fun onStop() { channel.close(); super.onStop() }
    override fun onBackPressed() { if (!nsh.handleBack()) super.onBackPressed() }
    override fun onDestroy() { nsh.destroy(); super.onDestroy() }
}

class TileConsentActivity : MainActivity()
