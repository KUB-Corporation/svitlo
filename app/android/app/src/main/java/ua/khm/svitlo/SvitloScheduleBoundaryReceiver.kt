package ua.khm.svitlo

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SvitloScheduleBoundaryReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        SvitloSyncWorker.enqueueRefresh(context)
    }
}
