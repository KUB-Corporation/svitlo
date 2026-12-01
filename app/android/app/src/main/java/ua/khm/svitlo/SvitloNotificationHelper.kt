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
        val remaining = formatRemaining(model?.currentIntervalEndsAtMillis)
        val period = model?.currentInterval?.let {
            "${formatMinute(it.startMinute)}–${formatMinute(it.endMinute)}"
        }
        val expandedSubtitle = period?.let { "• Період $it" } ?: "• Немає даних на сьогодні"
        bindStatus(
            collapsed,
            queue,
            SvitloTimelineRenderer.render(context, model, widthDp = 320, heightDp = 14),
            model?.currentIntervalEndsAtMillis,
            remaining
        )
        bindStatus(
            expanded,
            queue,
            SvitloTimelineRenderer.render(context, model, widthDp = 320, heightDp = 18),
            model?.currentIntervalEndsAtMillis,
            remaining,
            expandedSubtitle
        )

        val notification = NotificationCompat.Builder(context, STATUS_CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_svitlo)
            .setContentTitle("⚡ Світло • $queue")
            .setContentText(expandedSubtitle)
            .setContentIntent(openApp(context, STATUS_NOTIFICATION_ID))
            .setCustomContentView(collapsed)
            .setCustomBigContentView(expanded)
            .setStyle(NotificationCompat.DecoratedCustomViewStyle())
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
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
        timeline: android.graphics.Bitmap,
        endAt: Long?,
        remaining: String,
        expandedSubtitle: String? = null
    ) {
        views.setImageViewResource(R.id.notification_icon, R.mipmap.ic_launcher)
        views.setTextViewText(R.id.notification_title, "⚡ Світло • $queue")
        views.setImageViewBitmap(R.id.notification_timeline, timeline)
        views.setViewVisibility(R.id.notification_timeline, android.view.View.VISIBLE)
        if (endAt == null || endAt <= System.currentTimeMillis()) {
            views.setTextViewText(R.id.notification_countdown, remaining)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val base = SystemClock.elapsedRealtime() + endAt - System.currentTimeMillis()
            views.setChronometer(R.id.notification_countdown, base, "залишилось %s", true)
            views.setChronometerCountDown(R.id.notification_countdown, true)
        } else {
            views.setTextViewText(R.id.notification_countdown, remaining)
        }
        if (expandedSubtitle == null) {
            return
        } else {
            views.setTextViewText(R.id.notification_queue, "Черга $queue")
            views.setTextViewText(R.id.notification_subtitle, expandedSubtitle)
        }
    }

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

    private fun formatRemaining(endAt: Long?): String {
        if (endAt == null) return "Немає даних"
        val remainingMinutes = (
            (endAt - System.currentTimeMillis()).coerceAtLeast(0L) + 59_999L
            ) / 60_000L
        return if (remainingMinutes == 0L) {
            "залишилось менше 1 хв"
        } else {
            "залишилось $remainingMinutes хв"
        }
    }

    private fun formatMinute(minute: Int): String {
        if (minute == 1440) return "24:00"
        return "%02d:%02d".format(minute / 60, minute % 60)
    }
}
