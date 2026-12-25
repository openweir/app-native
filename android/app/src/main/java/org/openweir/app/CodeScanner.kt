package org.openweir.app

import android.Manifest.permission.CAMERA
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.TextureView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import com.longbridge.nsh.NshHostReply
import com.longbridge.nsh.NshView
import kotlin.concurrent.thread

private const val WORDS = "words"
private const val TEXT = "text"
private const val CAMERA_PERMISSION = 1
private const val PICTURE = 2

/** Answers the app's `scanCode` with the text of a QR code, or null when the user leaves. */
internal class CodeScanner(private val activity: Activity, private val request: Int, private val nsh: NshView) {
    private var reply: NshHostReply? = null

    init {
        nsh.handle("scanCode") { value, answer ->
            val words = Bundle()
            (value as? Map<*, *>)?.forEach { (key, word) -> words.putString(key.toString(), word as? String) }
            activity.runOnUiThread {
                if (reply != null) return@runOnUiThread answer.resolve(null)
                reply = answer
                activity.startActivityForResult(Intent(activity, ScanActivity::class.java).putExtra(WORDS, words), request)
            }
        }
    }

    /** A link read while Android had ended the app, and with it the page that asked, opens like one from another app. */
    fun finished(data: Intent?) {
        val text = data?.getStringExtra(TEXT)
        reply?.let {
            reply = null
            return it.resolve(text)
        }
        if (text == null || !Regex("https?://.*", RegexOption.IGNORE_CASE).matches(text)) return
        nsh.handleUrlSchemeIntent(Intent(Intent.ACTION_VIEW, Uri.Builder().scheme("openweir").authority("install-config")
            .appendQueryParameter("url", text).build()))
    }
}

class ScanActivity : Activity() {
    private lateinit var camera: CodeCamera
    private lateinit var preview: TextureView
    private lateinit var frame: View
    private lateinit var hint: TextView
    private lateinit var torch: Button
    private var answered = false
    private var picking = false

    private fun word(key: String) = intent.getBundleExtra(WORDS)?.getString(key).orEmpty()
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false)
        else @Suppress("DEPRECATION") window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
            View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        preview = TextureView(this)
        frame = FrameView(this)
        hint = label("", 14f).apply { alpha = 0.85f }
        torch = pill(R.drawable.torch, word("torch")) { light(!torch.isSelected) }
        camera = CodeCamera(this, preview, { show(false) }, ::answer)
        setContentView(FrameLayout(this).apply {
            addView(preview, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(controls(), FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        })
        val ask = camera.available && !allowed() && state == null
        show(camera.available && (allowed() || ask))
        if (ask) requestPermissions(arrayOf(CAMERA), CAMERA_PERMISSION)
    }

    private fun controls() = FrameLayout(this).apply {
        val close = ImageButton(context).apply {
            setImageResource(R.drawable.close)
            contentDescription = word("close")
            background = glass()
            setOnClickListener { finish() }
        }
        val middle = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            addView(frame, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
            addView(hint, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(24) })
        }
        val bottom = LinearLayout(context).apply {
            addView(pill(R.drawable.photos, word("photos")) { pick() })
            addView(torch, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { marginStart = dp(16) })
        }
        addView(close, FrameLayout.LayoutParams(dp(48), dp(48), Gravity.TOP or Gravity.START).apply { setMargins(dp(12), dp(4), dp(12), 0) })
        addView(label(word("title"), 17f), FrameLayout.LayoutParams(WRAP_CONTENT, dp(48), Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = dp(4) })
        addView(middle, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT).apply { setMargins(dp(24), dp(64), dp(24), dp(96)) })
        addView(bottom, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL).apply { bottomMargin = dp(24) })
        setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                .let { view.setPadding(it.left, it.top, it.right, it.bottom) }
            else @Suppress("DEPRECATION") view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
    }

    private fun label(text: String, size: Float) = TextView(this).apply {
        this.text = text
        textSize = size
        gravity = Gravity.CENTER
        setTextColor(Color.WHITE)
    }

    private fun pill(icon: Int, text: String, action: () -> Unit) = Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 15f
        minHeight = dp(48)
        stateListAnimator = null
        setTextColor(Color.WHITE)
        setCompoundDrawablesRelativeWithIntrinsicBounds(icon, 0, 0, 0)
        compoundDrawablePadding = dp(6)
        setPadding(dp(18), 0, dp(18), 0)
        background = glass()
        setOnClickListener { action() }
    }

    private fun glass(alpha: Int = 0x2E): RippleDrawable {
        val shape = GradientDrawable().apply {
            cornerRadius = dp(24).toFloat()
            setColor(Color.argb(alpha, 255, 255, 255))
        }
        return RippleDrawable(ColorStateList.valueOf(Color.argb(0x40, 255, 255, 255)), shape, null)
    }

    private fun light(on: Boolean) {
        camera.torch = on
        torch.isSelected = on
        torch.background = glass(if (on) 0x66 else 0x2E)
    }

    private fun allowed() = checkSelfPermission(CAMERA) == PERMISSION_GRANTED

    override fun onRequestPermissionsResult(code: Int, permissions: Array<String>, results: IntArray) {
        if (code == CAMERA_PERMISSION && !allowed()) show(false)
    }

    /** Without the camera, pictures can still be read. */
    private fun show(live: Boolean) {
        val shown = if (live) View.VISIBLE else View.GONE
        preview.visibility = shown
        frame.visibility = shown
        torch.visibility = if (camera.hasTorch) shown else View.GONE
        hint.text = word(if (live) "hint" else "noCamera")
    }

    override fun onResume() {
        super.onResume()
        if (!camera.available || !allowed()) return
        show(true)
        camera.start()
    }

    override fun onPause() {
        camera.stop()
        light(false)
        super.onPause()
    }

    private fun pick() {
        if (picking) return
        picking = true
        val file = Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)
        try {
            startActivityForResult(if (Build.VERSION.SDK_INT >= 33) Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*") else file, PICTURE)
        } catch (_: ActivityNotFoundException) {
            runCatching { startActivityForResult(file, PICTURE) }.onFailure { picking = false }
        }
    }

    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        super.onActivityResult(code, result, data)
        if (code == PICTURE) picking = false
        val picture = data?.data
        if (code != PICTURE || result != RESULT_OK || picture == null) return
        thread {
            val text = runCatching { read(picture) }.getOrNull()
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (text != null) answer(text)
                else AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert).setTitle(word("notFound")).setMessage(word("notFoundHint"))
                    .setPositiveButton(word("ok"), null).show()
            }
        }
    }

    // A large photo can read better at half the size.
    private fun read(picture: Uri): String? = listOf(4_000_000, 1_000_000).firstNotNullOfOrNull { limit ->
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(picture)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val options = BitmapFactory.Options().apply { inSampleSize = CodeReader.reduction(bounds.outWidth, bounds.outHeight, limit) }
        val decoded = contentResolver.openInputStream(picture)?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
        // Codes are often saved black on transparent, which reads as black on black.
        val opaque = Bitmap.createBitmap(decoded.width, decoded.height, Bitmap.Config.ARGB_8888)
        Canvas(opaque).apply { drawColor(Color.WHITE) }.drawBitmap(decoded, 0f, 0f, null)
        val pixels = IntArray(opaque.width * opaque.height)
        opaque.getPixels(pixels, 0, opaque.width, 0, 0, opaque.width, opaque.height)
        CodeReader.picture(pixels, opaque.width, opaque.height)
    }

    private fun answer(text: String) {
        if (answered) return
        answered = true
        window.decorView.performHapticFeedback(
            if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY)
        setResult(RESULT_OK, Intent().putExtra(TEXT, text))
        finish()
    }
}

/** The corners of the square to hold the code in; smaller where the screen is low. */
private class FrameView(context: Context) : View(context) {
    private val density = resources.displayMetrics.density
    private val path = Path()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.WHITE
        style = Paint.Style.STROKE
        strokeWidth = 4 * density
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    override fun onMeasure(width: Int, height: Int) {
        val room = minOf(MeasureSpec.getSize(width).toFloat(), MeasureSpec.getSize(height) - 64 * density)
        val side = room.coerceIn(96 * density, 260 * density).toInt()
        setMeasuredDimension(side, side)
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        val near = 2 * density
        val far = width - near
        val length = 28 * density
        path.rewind()
        for ((x, y) in listOf(near to near, far to near, near to far, far to far)) {
            path.moveTo(if (x == near) x + length else x - length, y)
            path.lineTo(x, y)
            path.lineTo(x, if (y == near) y + length else y - length)
        }
    }

    override fun onDraw(canvas: Canvas) = canvas.drawPath(path, paint)
}
