package ua.khm.svitlo

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat

internal object SvitloWidgetRenderer {
    fun updateAll(context: Context) {
        val manager = AppWidgetManager.getInstance(context)
        updateProvider(
            context,
            manager,
            SvitloWidgetCompactProvider::class.java,
            ::updateCompact
        )
        updateProvider(
            context,
            manager,
            SvitloWidgetTimelineProvider::class.java,
            ::updateTimeline
        )
    }

    fun updateCompact(context: Context, manager: AppWidgetManager, widgetId: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_svitlo_compact)
        val (queue, model) = currentModel(context)
        bindHeader(
            context,
            views,
            widgetId,
            queue,
            model,
            R.id.widget_compact_root,
            R.id.widget_compact_queue,
            R.id.widget_compact_status_icon,
            R.id.widget_compact_status,
            R.id.widget_compact_countdown,
            R.id.widget_compact_refresh
        )
        manager.updateAppWidget(widgetId, views)
    }

    fun updateTimeline(context: Context, manager: AppWidgetManager, widgetId: Int) {
        val views = RemoteViews(context.packageName, R.layout.widget_svitlo_timeline)
        val (queue, model) = currentModel(context)
        bindHeader(
            context,
            views,
            widgetId,
            queue,
            model,
            R.id.widget_timeline_root,
            R.id.widget_timeline_queue,
            R.id.widget_timeline_status_icon,
            R.id.widget_timeline_status,
            R.id.widget_timeline_countdown,
            R.id.widget_timeline_refresh
        )
        views.setImageViewBitmap(
            R.id.widget_timeline_bar,
            SvitloTimelineRenderer.render(context, model, widthDp = 320, heightDp = 32)
        )
        manager.updateAppWidget(widgetId, views)
    }

    private fun bindHeader(
        context: Context,
        views: RemoteViews,
        widgetId: Int,
        queue: String?,
        model: SvitloTimelineModel?,
        rootId: Int,
        queueId: Int,
        statusIconId: Int,
        statusId: Int,
        countdownId: Int,
        refreshId: Int
    ) {
        views.setTextViewText(
            queueId,
            queue?.let { "ЧЕРГА $it" } ?: "ЧЕРГУ НЕ ВИБРАНО"
        )
        views.setTextViewText(statusId, model?.statusText ?: "Немає даних")
        val state = model?.currentInterval?.state
        val (icon, color) = when (state) {
            SvitloPowerState.ON -> R.drawable.ic_status_on to R.color.svitlo_status_on
            SvitloPowerState.OFF -> R.drawable.ic_status_off to R.color.svitlo_status_off
            SvitloPowerState.POSSIBLE -> R.drawable.ic_status_possible to R.color.svitlo_status_possible
            else -> R.drawable.ic_status_unknown to R.color.svitlo_text_muted
        }
        views.setImageViewResource(statusIconId, icon)
        views.setTextColor(statusId, ContextCompat.getColor(context, color))
        bindCountdown(context, views, countdownId, model?.currentIntervalEndsAtMillis)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPendingIntent = PendingIntent.getActivity(
            context,
            OPEN_REQUEST_CODE + widgetId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(rootId, openPendingIntent)

        val refreshIntent = Intent(context, SvitloWidgetActionReceiver::class.java)
            .setAction(SvitloWidgetActionReceiver.ACTION_REFRESH)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId)
        val refreshPendingIntent = PendingIntent.getBroadcast(
            context,
            REFRESH_REQUEST_CODE + widgetId,
            refreshIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        views.setOnClickPendingIntent(refreshId, refreshPendingIntent)
    }

    private fun bindCountdown(
        context: Context,
        views: RemoteViews,
        countdownId: Int,
        endAtMillis: Long?
    ) {
        if (endAtMillis == null || endAtMillis <= System.currentTimeMillis()) {
            views.setViewVisibility(countdownId, View.GONE)
            return
        }
        views.setViewVisibility(countdownId, View.VISIBLE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            val base = SystemClock.elapsedRealtime() + endAtMillis - System.currentTimeMillis()
            views.setChronometer(countdownId, base, "До зміни · %s", true)
            views.setChronometerCountDown(countdownId, true)
        } else {
            val totalMinutes = (endAtMillis - System.currentTimeMillis()).coerceAtLeast(0) / 60_000
            views.setTextViewText(
                countdownId,
                "До зміни · %02d:%02d".format(totalMinutes / 60, totalMinutes % 60)
            )
        }
    }

    private fun currentModel(context: Context): Pair<String?, SvitloTimelineModel?> {
        val queue = SvitloPrefs.selectedQueue(context)
        val model = try {
            SvitloPrefs.timelineModel(context)
        } catch (error: IllegalArgumentException) {
            android.util.Log.e(TAG, "Could not render the saved widget schedule.", error)
            null
        }
        return queue to model
    }

    private fun updateProvider(
        context: Context,
        manager: AppWidgetManager,
        provider: Class<*>,
        update: (Context, AppWidgetManager, Int) -> Unit
    ) {
        val component = ComponentName(context, provider)
        manager.getAppWidgetIds(component).forEach { widgetId ->
            update(context, manager, widgetId)
        }
    }

    private const val OPEN_REQUEST_CODE = 4100
    private const val REFRESH_REQUEST_CODE = 4200
    private const val TAG = "SvitloWidgetRenderer"
}
