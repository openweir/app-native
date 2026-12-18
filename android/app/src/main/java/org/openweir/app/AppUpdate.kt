package org.openweir.app

import android.app.Activity
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageInfo
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.OpenableColumns
import android.provider.Settings
import com.longbridge.nsh.NshView
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

internal class AppUpdate(private val activity: Activity, private val nsh: NshView, state: Bundle?) {
    private val directory = File(activity.cacheDir, "updates")
    private var pending = state?.getString("pendingUpdate")?.let { File(directory, it) }
    private var active: Download? = null

    init {
        nsh.handle("app-update-install") { value, _ ->
            val options = value as? Map<*, *>
            val version = options?.get("version") as? String
            val bases = (options?.get("bases") as? List<*>)?.filterIsInstance<String>().orEmpty()
            activity.runOnUiThread {
                if (active != null || pending != null) return@runOnUiThread
                if (version == null || !version.matches(Regex("[0-9][0-9A-Za-z.+_-]*"))) {
                    result("failed", "mismatch")
                } else {
                    val download = Download(version)
                    active = download
                    thread { download.run(bases) }
                }
            }
        }
        nsh.handle("app-update-cancel") { _, _ -> activity.runOnUiThread { cancel() } }
    }

    private fun result(status: String, error: String? = null) {
        val data = mutableMapOf("result" to status)
        if (error != null) data["error"] = error
        nsh.send("app-update-result", data)
    }

    fun cancel() {
        val download = active ?: return
        active = null
        download.stop()
        if (!activity.isDestroyed) result("cancelled")
    }

    fun save(state: Bundle) {
        state.putString("pendingUpdate", pending?.name)
    }

    fun resume() {
        val file = pending ?: return
        pending = null
        install(file, true)
    }

    private fun install(file: File, resumed: Boolean = false) {
        try {
            if (!activity.packageManager.canRequestPackageInstalls()) {
                if (resumed) return result("cancelled")
                activity.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${activity.packageName}")))
                pending = file
                return result("permission")
            }
            val uri = Uri.Builder().scheme("content").authority("${activity.packageName}.updates").appendPath(file.name).build()
            activity.startActivity(Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            result("installing")
        } catch (_: Exception) {
            result("failed", "storage")
        }
    }

    private inner class Download(private val version: String) {
        private val apk = File(directory, "OpenWeir-$version.apk")
        private val part = File(directory, "${apk.name}.part")
        @Volatile private var stopped = false
        @Volatile private var connection: HttpURLConnection? = null
        private var lastProgress = 0L

        fun stop() {
            stopped = true
            val current = connection
            thread { current?.disconnect() }
        }

        fun run(bases: List<String>) {
            val error = synchronized(lock) {
                if (stopped) return
                try {
                    download(bases)
                } catch (_: Exception) {
                    "storage"
                } finally {
                    part.delete()
                }
            }
            activity.runOnUiThread {
                if (active !== this || activity.isDestroyed) return@runOnUiThread
                active = null
                if (error == null) install(apk) else result("failed", error)
            }
        }

        private fun download(bases: List<String>): String? {
            if (!directory.mkdirs() && !directory.isDirectory) return "storage"
            val files = directory.listFiles() ?: return "storage"
            if (files.any { !it.delete() }) return "storage"
            val abi = Build.SUPPORTED_ABIS.firstOrNull { it in listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
            val name = "OpenWeir-$version-android" + (abi?.let { "-$it" } ?: "") + ".apk"
            for (base in bases) {
                if (stopped) break
                if (!base.startsWith("https://")) continue
                val error = try {
                    fetch(base.trimEnd('/') + "/" + name)
                } catch (_: IOException) {
                    "network"
                } finally {
                    connection?.disconnect()
                    connection = null
                }
                if (stopped) break
                if (error == "network") continue
                if (error != null) return error
                if (!part.renameTo(apk)) return "storage"
                val manager = activity.packageManager
                val archive = manager.getPackageArchiveInfo(apk.path, 0) ?: return "mismatch"
                val installed = manager.getPackageInfo(activity.packageName, 0)
                if (archive.packageName != activity.packageName || archive.versionName != version ||
                    code(archive) <= code(installed)) return "mismatch"
                return null
            }
            return "network"
        }

        private fun fetch(url: String): String? {
            val http = URL(url).openConnection() as HttpURLConnection
            connection = http
            http.instanceFollowRedirects = true
            http.connectTimeout = 15_000
            http.readTimeout = 60_000
            if (stopped || http.responseCode != 200) return "network"
            val total = http.contentLengthLong.takeIf { it >= 0 }
            if (total != null && total > MAX_APK_BYTES) return "network"
            val limit = total ?: MAX_APK_BYTES
            var received = 0L
            http.inputStream.use { input ->
                try {
                    part.outputStream().use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (!stopped) {
                            val count = try { input.read(buffer) } catch (_: IOException) { return "network" }
                            if (count < 0) break
                            if (received + count > limit) return "network"
                            output.write(buffer, 0, count)
                            received += count
                            val now = SystemClock.elapsedRealtime()
                            if (now - lastProgress >= 200) {
                                lastProgress = now
                                val progress = mapOf("received" to received, "total" to total)
                                activity.runOnUiThread {
                                    if (active === this) nsh.send("app-update-progress", progress)
                                }
                            }
                        }
                    }
                } catch (_: IOException) {
                    return "storage"
                }
            }
            return if (total != null && total != received) "network" else null
        }
    }

    private companion object {
        const val MAX_APK_BYTES = 256L * 1024 * 1024
        val lock = Any()
        @Suppress("DEPRECATION")
        fun code(info: PackageInfo) = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()
    }
}

/** Hands a downloaded update in the cache's `updates` folder to the system installer, read only. */
class UpdateFiles : ContentProvider() {
    override fun onCreate() = true

    private fun file(uri: Uri): File {
        val directory = File(context!!.cacheDir, "updates").canonicalFile
        val file = File(directory, uri.lastPathSegment ?: throw FileNotFoundException()).canonicalFile
        if (file.parentFile != directory || file.extension != "apk" || !file.isFile) throw FileNotFoundException()
        return file
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException()
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri) = "application/vnd.android.package-archive"

    override fun query(uri: Uri, projection: Array<String>?, selection: String?, args: Array<String>?, order: String?): Cursor {
        val file = file(uri)
        val columns = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        return MatrixCursor(columns, 1).apply {
            addRow(columns.map { when (it) { OpenableColumns.DISPLAY_NAME -> file.name; OpenableColumns.SIZE -> file.length(); else -> null } })
        }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<String>?) = 0
    override fun delete(uri: Uri, selection: String?, args: Array<String>?) = 0
}
