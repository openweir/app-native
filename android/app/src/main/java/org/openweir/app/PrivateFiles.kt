package org.openweir.app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/** Serves the files of one private folder, read only. */
abstract class PrivateFiles(private val folder: Context.() -> File) : ContentProvider() {
    protected open fun serves(file: File) = true

    override fun onCreate() = true

    private fun file(uri: Uri): File =
        uri.lastPathSegment?.let { context!!.folder().fileNamed(it) }?.takeIf(::serves) ?: throw FileNotFoundException()

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw FileNotFoundException()
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY)
    }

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

/** The regular file at [path], or null when it is not directly inside this folder. Links are followed first. */
internal fun File.fileAt(path: String): File? =
    File(path).canonicalFile.takeIf { it.parentFile == canonicalFile && it.isFile }

internal fun File.fileNamed(name: String): File? = fileAt(File(this, name).path)

internal fun Context.contentUri(authority: String, file: File): Uri =
    Uri.Builder().scheme("content").authority("$packageName.$authority").appendPath(file.name).build()
