package ua.khm.svitlo

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SvitloWidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REFRESH) return
        SvitloSyncWorker.enqueueRefresh(context)
    }

    companion object {
        const val ACTION_REFRESH = "ua.khm.svitlo.action.REFRESH_WIDGET"
    }
}
