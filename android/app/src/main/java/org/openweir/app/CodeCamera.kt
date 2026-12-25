package org.openweir.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import android.view.Surface
import android.view.TextureView
import kotlin.math.abs

/**
 * Shows the camera in [view] and reports the first QR code it sees. Everything but the reading
 * runs on the main thread.
 */
internal class CodeCamera(
    private val activity: Activity,
    private val view: TextureView,
    private val failed: () -> Unit,
    private val found: (String) -> Unit,
) : TextureView.SurfaceTextureListener {
    private val manager = activity.getSystemService(Context.CAMERA_SERVICE) as CameraManager
    private val main = Handler(activity.mainLooper)
    private val id = runCatching {
        val facing = manager.cameraIdList.associateWith { manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) }
        facing.entries.firstOrNull { it.value == CameraCharacteristics.LENS_FACING_BACK }?.key ?: facing.keys.firstOrNull()
    }.getOrNull()
    private val traits = id?.let { runCatching { manager.getCameraCharacteristics(it) }.getOrNull() }
    private val size = traits?.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.let { map ->
        val shown = map.getOutputSizes(SurfaceTexture::class.java).orEmpty().toSet()
        frameSize(map.getOutputSizes(ImageFormat.YUV_420_888).orEmpty().filter { it in shown })
    }

    val available = size != null
    val hasTorch = traits?.get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
    var torch = false
        set(on) {
            field = on
            preview()
        }

    private var running = false
    private var reading: HandlerThread? = null
    private var reader: ImageReader? = null
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var request: CaptureRequest.Builder? = null
    private val displays = activity.getSystemService(DisplayManager::class.java)
    // Turning the device straight over changes neither the view's size nor the configuration.
    private val turned = object : DisplayManager.DisplayListener {
        override fun onDisplayChanged(display: Int) = layout()
        override fun onDisplayAdded(display: Int) {}
        override fun onDisplayRemoved(display: Int) {}
    }

    init {
        view.surfaceTextureListener = this
    }

    fun start() {
        running = true
        displays.registerDisplayListener(turned, main)
        if (view.isAvailable) open()
    }

    fun stop() {
        running = false
        displays.unregisterDisplayListener(turned)
        close()
    }

    private fun close() {
        session = null
        request = null
        torch = false
        device?.close()
        device = null
        // On the thread that reads its frames, so that none is read once closed.
        reading?.let { thread ->
            val frames = reader
            Handler(thread.looper).post { frames?.close() }
            thread.quitSafely()
        }
        reader = null
        reading = null
    }

    @SuppressLint("MissingPermission")
    private fun open() {
        val size = size ?: return
        if (!running || reading != null) return
        val thread = HandlerThread("code-reader").apply { start() }
        reading = thread
        reader = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 2).apply {
            setOnImageAvailableListener(::read, Handler(thread.looper))
        }
        layout()
        try {
            manager.openCamera(id!!, object : CameraDevice.StateCallback() {
                override fun onOpened(camera: CameraDevice) {
                    if (reading !== thread) return camera.close()
                    device = camera
                    configure(camera, size)
                }
                override fun onDisconnected(camera: CameraDevice) = lost(camera)
                override fun onError(camera: CameraDevice, error: Int) = lost(camera)
                private fun lost(camera: CameraDevice) {
                    camera.close()
                    if (reading === thread) fail()
                }
            }, main)
        } catch (_: Exception) {
            fail()
        }
    }

    @Suppress("DEPRECATION")
    private fun configure(camera: CameraDevice, size: Size) {
        val texture = view.surfaceTexture ?: return
        val frames = reader?.surface ?: return
        texture.setDefaultBufferSize(size.width, size.height)
        val shown = Surface(texture)
        try {
            request = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                addTarget(shown)
                addTarget(frames)
                val focus = traits?.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES) ?: IntArray(0)
                if (CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE in focus) {
                    set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
                }
            }
            camera.createCaptureSession(listOf(shown, frames), object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(configured: CameraCaptureSession) {
                    if (device !== camera) return
                    session = configured
                    preview()
                }
                override fun onConfigureFailed(session: CameraCaptureSession) {
                    if (device === camera) fail()
                }
            }, main)
        } catch (_: Exception) {
            fail()
        }
    }

    private fun preview() {
        val session = session ?: return
        val request = request ?: return
        request.set(CaptureRequest.FLASH_MODE, if (torch) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF)
        runCatching { session.setRepeatingRequest(request.build(), null, main) }
    }

    private fun read(reader: ImageReader) {
        val text = runCatching {
            reader.acquireLatestImage()?.use { image ->
                val plane = image.planes[0]
                // The last row can end before its stride does.
                val luminance = ByteArray(plane.rowStride * image.height)
                plane.buffer.get(luminance, 0, minOf(plane.buffer.remaining(), luminance.size))
                CodeReader.frame(luminance, plane.rowStride, image.width, image.height)
            }
        }.getOrNull() ?: return
        main.post { if (running) found(text) }
    }

    private fun fail() {
        stop()
        failed()
    }

    /** Fills the view with the picture, upright and in proportion, whichever way the device is held. */
    @Suppress("DEPRECATION")
    fun layout() {
        val size = size ?: return
        if (view.width == 0 || view.height == 0) return
        val sideways = (traits?.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90) % 180 != 0
        val width = (if (sideways) size.height else size.width).toFloat()
        val height = (if (sideways) size.width else size.height).toFloat()
        val turns = activity.windowManager.defaultDisplay.rotation
        val across = turns % 2 == 1
        val fill = maxOf(view.width / (if (across) height else width), view.height / (if (across) width else height))
        val x = view.width / 2f
        val y = view.height / 2f
        view.setTransform(Matrix().apply {
            setScale(fill * width / view.width, fill * height / view.height, x, y)
            postRotate(-90f * turns, x, y)
        })
    }

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) = open()
    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) = layout()
    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) {}
    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        close()
        return true
    }
}

/** Sharp enough for a dense code, small enough to read several times a second. */
private fun frameSize(sizes: List<Size>) = sizes.filter { it.width <= 1920 && it.height <= 1080 }
    .minByOrNull { abs(it.width * it.height - 1280 * 720) } ?: sizes.minByOrNull { it.width * it.height }
