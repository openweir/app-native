package org.openweir.app

import com.google.zxing.BarcodeFormat
import com.google.zxing.common.BitMatrix
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private const val WIDTH = 640
private const val HEIGHT = 480
private const val LINK = "https://sub.example.com/s/k3?flag=clash&name=%E5%B7%A5%E4%BD%9C"

class CodeReaderTest {
    private val code: BitMatrix = QRCodeWriter().encode(LINK, BarcodeFormat.QR_CODE, WIDTH, HEIGHT)

    private fun picture(dark: Int, light: Int) = IntArray(WIDTH * HEIGHT) { if (code[it % WIDTH, it / WIDTH]) dark else light }

    @Test fun readsAFrameWhoseRowsArePadded() {
        val stride = WIDTH + 64
        val frame = ByteArray(stride * HEIGHT) { if (it % stride < WIDTH && code[it % stride, it / stride]) 16 else -21 }
        assertEquals(LINK, CodeReader.frame(frame, stride, WIDTH, HEIGHT))
    }

    @Test fun readsAPictureInEitherContrast() {
        assertEquals(LINK, CodeReader.picture(picture(0xFF000000.toInt(), -1), WIDTH, HEIGHT))
        assertEquals(LINK, CodeReader.picture(picture(-1, 0xFF101010.toInt()), WIDTH, HEIGHT))
    }

    @Test fun aLongScreenshotKeepsItsWidth() {
        assertEquals(1, CodeReader.reduction(1080, 2400, 4_000_000))
        assertEquals(2, CodeReader.reduction(1080, 8400, 4_000_000))
        assertEquals(2, CodeReader.reduction(4000, 3000, 4_000_000))
        assertEquals(4, CodeReader.reduction(4000, 3000, 1_000_000))
        assertEquals(1, CodeReader.reduction(-1, -1, 1_000_000))
    }

    @Test fun findsNothingWhereThereIsNoCode() {
        assertNull(CodeReader.frame(ByteArray(WIDTH * HEIGHT), WIDTH, WIDTH, HEIGHT))
        assertNull(CodeReader.picture(IntArray(WIDTH * HEIGHT) { -1 }, WIDTH, HEIGHT))
    }
}
