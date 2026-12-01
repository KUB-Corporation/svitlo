package ua.khm.svitlo

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SvitloReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val preferences = context.getSharedPreferences("svitlo_native", Context.MODE_PRIVATE)
        if (!preferences.getBoolean("notifications_enabled", false)) return
        val queue = SvitloPrefs.selectedQueue(context) ?: return
        val summary = preferences.getString("schedule_summary", "Немає даних") ?: "Немає даних"
        SvitloNotifications.showReminder(context, queue, summary)
    }
}
