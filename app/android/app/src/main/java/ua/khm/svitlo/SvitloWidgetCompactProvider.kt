package ua.khm.svitlo

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context

class SvitloWidgetCompactProvider : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        appWidgetIds.forEach { widgetId ->
            SvitloWidgetRenderer.updateCompact(context, appWidgetManager, widgetId)
        }
        SvitloSyncWorker.ensureScheduled(context)
    }
}
