package ua.khm.svitlo

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import java.util.Calendar
import java.util.TimeZone
import kotlin.math.max
import kotlin.math.roundToInt

internal object SvitloTimelineRenderer {
    private const val KYIV_TIME_ZONE = "Europe/Kyiv"

    fun render(
        context: Context,
        model: SvitloTimelineModel?,
        widthDp: Int = 320,
        heightDp: Int = 30
    ): Bitmap {
        val density = context.resources.displayMetrics.density
        val widthPx = max(1, (widthDp * density).roundToInt())
        val heightPx = max(1, (heightDp * density).roundToInt())
        val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap).apply { scale(density, density) }
        val width = widthDp.toFloat()
        val height = heightDp.toFloat()
        val radius = height / 2f
        val bounds = RectF(0f, 0f, width, height)
        val clip = Path().apply {
            addRoundRect(bounds, radius, radius, Path.Direction.CW)
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)

        paint.color = Color.parseColor("#151C28")
        canvas.drawRoundRect(bounds, radius, radius, paint)
        canvas.save()
        canvas.clipPath(clip)

        val trackPadding = 2f
        val trackTop = trackPadding
        val trackBottom = height - trackPadding
        val trackHeight = trackBottom - trackTop
        val trackRadius = trackHeight / 2f
        paint.color = Color.parseColor("#273242")
        canvas.drawRoundRect(
            RectF(trackPadding, trackTop, width - trackPadding, trackBottom),
            trackRadius,
            trackRadius,
            paint
        )

        model?.intervals?.forEach { interval ->
            paint.color = when (interval.state) {
                SvitloPowerState.ON -> Color.parseColor("#10B981")
                SvitloPowerState.OFF -> Color.parseColor("#E25543")
                SvitloPowerState.POSSIBLE -> Color.parseColor("#E8B34B")
                SvitloPowerState.UNKNOWN -> Color.parseColor("#596579")
            }
            val left = width * interval.startMinute / 1440f
            val right = width * interval.endMinute / 1440f
            if (right > left) {
                canvas.drawRect(left, trackTop, right, trackBottom, paint)
            }
        }

        for (hour in 1 until 24) {
            val x = width * hour / 24f
            val majorTick = hour % 6 == 0
            paint.color = if (majorTick) {
                Color.argb(92, 9, 13, 20)
            } else {
                Color.argb(42, 9, 13, 20)
            }
            paint.strokeWidth = if (majorTick) 1.2f else 0.7f
            canvas.drawLine(
                x,
                if (majorTick) trackTop else trackTop + trackHeight * 0.24f,
                x,
                if (majorTick) trackBottom else trackBottom - trackHeight * 0.24f,
                paint
            )
        }
        canvas.restore()

        val minuteNow = model?.currentMinute ?: currentKyivMinute()
        val markerX = (width * minuteNow / 1440f).coerceIn(0f, width)
        paint.color = Color.WHITE
        paint.strokeWidth = max(1.6f, density)
        canvas.drawLine(markerX, 1f, markerX, height - 1f, paint)
        canvas.drawCircle(markerX, height / 2f, 2.4f, paint)
        return bitmap
    }

    private fun currentKyivMinute(): Int {
        val now = Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE))
        return now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    }
}
