package ua.khm.svitlo

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews

class SvitloWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        appWidgetIds.forEach { id -> updateWidget(context, appWidgetManager, id) }
    }

    companion object {
        private const val PREFERENCES = "svitlo_native"
        private const val KEY_QUEUE = "selected_queue"
        private const val KEY_SCHEDULE = "schedule_json"

        fun updateAll(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val component = ComponentName(context, SvitloWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            ids.forEach { id -> updateWidget(context, manager, id) }
        }

        private fun updateWidget(
            context: Context,
            manager: AppWidgetManager,
            widgetId: Int
        ) {
            val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
            val queue = preferences.getString(KEY_QUEUE, null)
            val schedule = preferences.getString(KEY_SCHEDULE, null)
            val snapshot = try {
                SvitloScheduleSnapshotReader.read(schedule, queue)
            } catch (error: IllegalArgumentException) {
                android.util.Log.w("SvitloWidgetProvider", "Saved schedule data is invalid.", error)
                SvitloScheduleSnapshot("Немає даних", null)
            }
            val views = RemoteViews(context.packageName, R.layout.widget_svitlo)
            views.setTextViewText(
                R.id.widget_queue,
                queue?.let { "Черга $it" } ?: "Чергу не вибрано"
            )
            views.setTextViewText(R.id.widget_status, snapshot.summary)

            val openIntent = Intent(context, MainActivity::class.java)
            val openPendingIntent = PendingIntent.getActivity(
                context,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widget_root, openPendingIntent)
            manager.updateAppWidget(widgetId, views)
        }
    }
}
