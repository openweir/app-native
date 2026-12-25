package org.openweir.app

import com.google.zxing.Binarizer
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.GlobalHistogramBinarizer
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

/** Reads the QR code in a camera frame or a picture. */
internal object CodeReader {
    private val thorough = mapOf(DecodeHintType.TRY_HARDER to true)

    /**
     * How many times smaller to read a picture so that it holds at most [limit] pixels. By area, not
     * by its longer side, which would shrink the code in a long screenshot beyond reading.
     */
    fun reduction(width: Int, height: Int, limit: Int): Int {
        var times = 1
        while ((width / times).toLong() * (height / times) > limit) times *= 2
        return times
    }

    /** [luminance] is the frame's Y plane, [stride] bytes a row. */
    fun frame(luminance: ByteArray, stride: Int, width: Int, height: Int): String? {
        val source = PlanarYUVLuminanceSource(luminance, stride, height, 0, 0, width, height, false)
        return read(source, emptyMap(), ::HybridBinarizer)
    }

    fun picture(pixels: IntArray, width: Int, height: Int): String? {
        val source = RGBLuminanceSource(width, height, pixels)
        return read(source, thorough, ::HybridBinarizer)
            ?: read(source, thorough, ::GlobalHistogramBinarizer)
            ?: read(source.invert(), thorough, ::HybridBinarizer)
    }

    private fun read(source: LuminanceSource, hints: Map<DecodeHintType, Any>,
        binarizer: (LuminanceSource) -> Binarizer): String? = try {
        QRCodeReader().decode(BinaryBitmap(binarizer(source)), hints).text?.takeIf { it.isNotBlank() }
    } catch (_: ReaderException) {
        null
    }
}
