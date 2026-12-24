package org.openweir.app

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.longbridge.nsh.NshView
import java.io.File
import java.io.FileNotFoundException

internal class FileShare(private val activity: Activity, nsh: NshView) {
    init {
        nsh.handle("share-file") { value, reply ->
            runCatching {
                val path = (value as? Map<*, *>)?.get("path") as? String ?: throw FileNotFoundException()
                present(activity.exports().fileAt(path) ?: throw FileNotFoundException())
            }.fold({ reply.resolve(null) }, { reply.reject("Cannot share the file") })
        }
    }

    private fun present(file: File) {
        val uri = activity.contentUri("shared", file)
        val type = typeOf(file.name)
        val send = Intent(Intent.ACTION_SEND)
            .setType(type)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, file.name)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData(file.name, arrayOf(type), ClipData.Item(uri))
        activity.startActivity(Intent.createChooser(send, null))
    }
}

/** Hands the exported file to the app picked in the share sheet. */
class SharedFiles : PrivateFiles(Context::exports) {
    override fun getType(uri: Uri) = typeOf(uri.lastPathSegment.orEmpty())
}

/** Where the business layer puts an export; it holds only the last one. */
private fun Context.exports() = File(filesDir, "tmp/export")

private fun typeOf(name: String) = when (name.substringAfterLast('.', "").lowercase()) {
    "log", "txt" -> "text/plain"
    "json" -> "application/json"
    else -> "application/octet-stream"
}
