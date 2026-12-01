package ua.khm.svitlo

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

internal object SvitloNotifications {
    private const val REMINDER_CHANNEL = "svitlo_reminders"
    private const val REMINDER_NOTIFICATION_ID = 2102

    fun showReminder(context: Context, queue: String, summary: String) {
        if (!canPostNotifications(context)) return
        ensureChannels(context)
        NotificationManagerCompat.from(context).notify(
            REMINDER_NOTIFICATION_ID,
            notification(
                context,
                REMINDER_CHANNEL,
                "За 15 хвилин вимкнуть світло · $queue",
                summary
            )
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .build()
        )
    }

    fun cancelReminder(context: Context) {
        NotificationManagerCompat.from(context).cancel(REMINDER_NOTIFICATION_ID)
    }

    private fun notification(
        context: Context,
        channelId: String,
        title: String,
        text: String
    ): NotificationCompat.Builder {
        val openIntent = Intent(context, MainActivity::class.java)
        val openPendingIntent = PendingIntent.getActivity(
            context,
            1,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(context, channelId)
            .setSmallIcon(android.R.drawable.ic_menu_info_details)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openPendingIntent)
            .setShowWhen(false)
    }

    private fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(
            NotificationChannel(
                REMINDER_CHANNEL,
                "Нагадування про відключення",
                NotificationManager.IMPORTANCE_DEFAULT
            )
        )
    }

    private fun canPostNotifications(context: Context): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
    }
}
