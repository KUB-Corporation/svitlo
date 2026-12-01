package ua.khm.svitlo

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import android.widget.RemoteViews

internal object SvitloNotificationHelper {
    private const val STATUS_CHANNEL = "svitlo_timeline_status"
    private const val UPDATES_CHANNEL = "svitlo_schedule_updates"
    private const val STATUS_NOTIFICATION_ID = 2101
    private const val SHIFT_NOTIFICATION_ID = 2103
    private const val OUTAGES_NOTIFICATION_ID = 2104
    private const val TOMORROW_NOTIFICATION_ID = 2105
    private const val TAG = "SvitloNotification"

    private data class StatusWindow(
        val intervalText: String,
        val changeAtMillis: Long?,
        val changeLabel: String
    )

    fun showStatus(
        context: Context,
        queue: String?,
        model: SvitloTimelineModel?
    ) {
        val manager = NotificationManagerCompat.from(context)
        if (queue.isNullOrBlank() || !canPostNotifications(context)) {
            manager.cancel(STATUS_NOTIFICATION_ID)
            return
        }
        ensureChannels(context)

        val collapsed = RemoteViews(
            context.packageName,
            R.layout.notification_svitlo_collapsed
        )
        val expanded = RemoteViews(
            context.packageName,
            R.layout.notification_svitlo_expanded
        )
        val window = selectStatusWindow(model)
        val timeline = SvitloTimelineRenderer.render(context, model, widthDp = 320, heightDp = 8)
        bindStatus(collapsed, queue, window, timeline)
        bindStatus(expanded, queue, window, timeline)

        val notification = NotificationCompat.Builder(context, STATUS_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_svitlo)
            .setContentIntent(openApp(context, STATUS_NOTIFICATION_ID))
            .setCustomContentView(collapsed)
            .setCustomBigContentView(expanded)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setWhen(0L)
            .build()
        manager.notify(STATUS_NOTIFICATION_ID, notification)
    }

    fun showScheduleUpdate(context: Context, change: SvitloScheduleChange) {
        if (!canPostNotifications(context)) return
        ensureChannels(context)
        val notificationId = when (change.type) {
            SvitloScheduleChangeType.SHIFTED -> SHIFT_NOTIFICATION_ID
            SvitloScheduleChangeType.OUTAGES_UPDATED -> OUTAGES_NOTIFICATION_ID
            SvitloScheduleChangeType.TOMORROW_PUBLISHED -> TOMORROW_NOTIFICATION_ID
        }
        val text = change.notificationText
        val notification = NotificationCompat.Builder(context, UPDATES_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_svitlo)
            .setContentTitle("Оновлення графіка")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openApp(context, notificationId))
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .build()
        NotificationManagerCompat.from(context).notify(notificationId, notification)
    }

    private fun bindStatus(
        views: RemoteViews,
        queue: String,
        window: StatusWindow,
        timeline: android.graphics.Bitmap
    ) {
        views.setTextViewText(R.id.notification_title, "Черга $queue")
        views.setTextViewText(R.id.notification_interval, window.intervalText)
        views.setImageViewBitmap(R.id.notification_timeline, timeline)
        val now = System.currentTimeMillis()
        val changeAt = window.changeAtMillis
        if (changeAt == null) {
            views.setTextViewText(R.id.notification_countdown, "—")
        } else if (changeAt <= now) {
            views.setTextViewText(R.id.notification_countdown, "${window.changeLabel} зараз")
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val base = SystemClock.elapsedRealtime() + changeAt - now
            views.setChronometer(
                R.id.notification_countdown,
                base,
                "${window.changeLabel} через %s",
                true
            )
            views.setChronometerCountDown(R.id.notification_countdown, true)
        } else {
            views.setTextViewText(
                R.id.notification_countdown,
                formatRemaining(changeAt, now, window.changeLabel)
            )
        }
    }

    private fun selectStatusWindow(model: SvitloTimelineModel?): StatusWindow {
        if (model == null) return StatusWindow("Графік недоступний", null, "")

        val current = model.currentInterval
        if (current != null && isOutage(current.state)) {
            return StatusWindow(
                "Відключення ${formatMinute(current.startMinute)}–${formatMinute(current.endMinute)}",
                model.currentIntervalEndsAtMillis,
                "Увімкнення"
            )
        }

        val nextOutage = model.intervals.firstOrNull {
            isOutage(it.state) && it.startMinute > model.currentMinute
        }
        if (nextOutage != null) {
            return StatusWindow(
                "Відключення ${formatMinute(nextOutage.startMinute)}–${formatMinute(nextOutage.endMinute)}",
                model.nextOutageAtMillis,
                "Вимкнення"
            )
        }

        if (current != null && current.state == SvitloPowerState.ON) {
            return StatusWindow(
                "Світло до ${formatMinute(current.endMinute)}",
                model.currentIntervalEndsAtMillis,
                "Зміна"
            )
        }
        return StatusWindow("Графік недоступний", null, "")
    }

    private fun isOutage(state: SvitloPowerState): Boolean =
        state == SvitloPowerState.OFF || state == SvitloPowerState.POSSIBLE

    private fun openApp(context: Context, requestCode: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(
                STATUS_CHANNEL,
                "Поточний графік",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Поточний стан і 24-годинна шкала вибраної черги"
                setShowBadge(false)
            }
        )
        manager.createNotificationChannel(
            NotificationChannel(
                UPDATES_CHANNEL,
                "Оновлення графіка",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Сповіщення про зміщення та оновлення графіка"
                enableVibration(true)
            }
        )
    }

    private fun canPostNotifications(context: Context): Boolean {
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
            && (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED)
    }

    private fun formatRemaining(changeAt: Long, now: Long, changeLabel: String): String {
        val remainingMinutes = ((changeAt - now).coerceAtLeast(0L) + 59_999L) / 60_000L
        if (remainingMinutes == 0L) return "$changeLabel зараз"
        val hours = remainingMinutes / 60
        val minutes = remainingMinutes % 60
        val duration = if (hours == 0L) {
            "$minutes хв"
        } else if (minutes == 0L) {
            "$hours год"
        } else {
            "$hours год $minutes хв"
        }
        return "$changeLabel через $duration"
    }

    private fun formatMinute(minute: Int): String {
        if (minute == 1440) return "24:00"
        return "%02d:%02d".format(minute / 60, minute % 60)
    }
}
