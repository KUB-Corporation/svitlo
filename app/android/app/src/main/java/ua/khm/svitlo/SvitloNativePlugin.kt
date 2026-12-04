package ua.khm.svitlo

import android.Manifest
import android.content.Context
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "SvitloNativePlugin",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS]
        )
    ]
)
class SvitloNativePlugin : Plugin() {
    private val preferences by lazy {
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
    }

    override fun load() {
        super.load()
        SvitloSyncWorker.ensureScheduled(context)
        SvitloSyncWorker.enqueueRefresh(context)
    }

    @PluginMethod
    fun setSelectedQueue(call: PluginCall) {
        val queue = call.getString("queue")
        if (queue != null && !QUEUE_PATTERN.matches(queue)) {
            call.reject("queue must be in the form 1.1 through 6.2.")
            return
        }
        try {
            SvitloPrefs.setSelectedQueue(context, queue)
        } catch (error: IllegalArgumentException) {
            call.reject(error.message)
            return
        }
        SvitloSyncWorker.ensureScheduled(context)
        SvitloSyncWorker.enqueueRefresh(context)
        refreshNativeSurfaces()
        call.resolve()
    }

    @PluginMethod
    fun syncSchedule(call: PluginCall) {
        val schedule = call.getObject("schedule")
        if (schedule == null) {
            call.reject("schedule must be a JSON object.")
            return
        }
        val changes = try {
            SvitloPrefs.storeStatus(context, schedule.toString())
        } catch (error: IllegalArgumentException) {
            call.reject("Schedule data is invalid.", error)
            return
        }
        refreshNativeSurfaces()
        changes.forEach { SvitloNotificationHelper.showScheduleUpdate(context, it) }
        call.resolve()
    }

    @PluginMethod
    fun setNotificationsEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        preferences.edit().putBoolean(KEY_NOTIFICATIONS_ENABLED, enabled).apply()
        if (!enabled) {
            SvitloNativeSurfaces.cancelReminder(context)
            call.resolve()
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED
        ) {
            requestPermissionForAlias("notifications", call, "notificationsPermissionResult")
            return
        }
        refreshNativeSurfaces()
        call.resolve()
    }

    @PermissionCallback
    private fun notificationsPermissionResult(call: PluginCall) {
        if (getPermissionState("notifications") != PermissionState.GRANTED) {
            preferences.edit().putBoolean(KEY_NOTIFICATIONS_ENABLED, false).apply()
            call.reject("Notification permission was not granted.")
            return
        }
        refreshNativeSurfaces()
        call.resolve()
    }

    private fun refreshNativeSurfaces() {
        SvitloNativeSurfaces.refresh(context)
    }

    companion object {
        private const val PREFERENCES = "svitlo_native"
        private const val KEY_NOTIFICATIONS_ENABLED = "notifications_enabled"
        private val QUEUE_PATTERN = Regex("[1-6]\\.[1-2]")
    }
}
