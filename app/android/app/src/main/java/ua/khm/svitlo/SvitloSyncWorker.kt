package ua.khm.svitlo

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SvitloSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val queue = SvitloPrefs.selectedQueue(applicationContext)
        if (queue.isNullOrBlank()) return@withContext Result.success()

        try {
            val connection = (URL(applicationContext.getString(R.string.status_url))
                .openConnection() as HttpURLConnection).apply {
                connectTimeout = CONNECT_TIMEOUT_MILLIS
                readTimeout = READ_TIMEOUT_MILLIS
                requestMethod = "GET"
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Cache-Control", "no-cache")
                setRequestProperty("User-Agent", "Svitlo-Android/2")
            }
            val json = connection.useConnection {
                val httpStatus = this.responseCode
                if (httpStatus !in 200..299) {
                    throw IllegalStateException("Status endpoint returned HTTP $httpStatus.")
                }
                this.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            }

            val changes = SvitloPrefs.storeStatus(applicationContext, json)
            SvitloNativeSurfaces.refresh(applicationContext)
            changes.forEach {
                SvitloNotificationHelper.showScheduleUpdate(applicationContext, it)
            }
            Result.success()
        } catch (error: Exception) {
            Log.e(TAG, "Background schedule refresh failed.", error)
            Result.retry()
        }
    }

    private inline fun <T> HttpURLConnection.useConnection(block: HttpURLConnection.() -> T): T {
        try {
            return block()
        } finally {
            disconnect()
        }
    }

    companion object {
        private const val TAG = "SvitloSyncWorker"
        private const val UNIQUE_PERIODIC_NAME = "svitlo_periodic_schedule_sync"
        private const val UNIQUE_REFRESH_NAME = "svitlo_manual_schedule_refresh"
        private const val CONNECT_TIMEOUT_MILLIS = 15_000
        private const val READ_TIMEOUT_MILLIS = 20_000

        fun ensureScheduled(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = PeriodicWorkRequestBuilder<SvitloSyncWorker>(
                15,
                TimeUnit.MINUTES
            )
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_PERIODIC_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        fun enqueueRefresh(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val request = OneTimeWorkRequestBuilder<SvitloSyncWorker>()
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(
                UNIQUE_REFRESH_NAME,
                ExistingWorkPolicy.REPLACE,
                request
            )
        }
    }
}
