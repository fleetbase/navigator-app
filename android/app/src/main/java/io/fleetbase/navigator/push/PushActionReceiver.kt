package io.fleetbase.navigator.push

import android.app.NotificationManager
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import com.facebook.react.HeadlessJsTaskService

/**
 * A button on one of Navigator's notifications. The notification goes, and the
 * answer (with the typed reply, for a message) is handed to the app's JavaScript
 * as the headless task `NavigatorPushAction`, which sends it to the server through
 * the app's offline queue. The app is not opened.
 */
class PushActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val extras = intent.extras ?: return
        val action = extras.getString(PushActions.EXTRA_ACTION) ?: return
        val notificationId = extras.getInt(PushActions.EXTRA_NOTIFICATION_ID, 0)
        context.getSystemService(NotificationManager::class.java)?.cancel(notificationId)

        // "Not yet" only puts the question away; the app asks again after the driver leaves and comes back.
        if (action == PushActions.ARRIVAL_NOT_YET) return

        val task = Bundle()
        for (key in extras.keySet()) {
            val value = extras.get(key)
            if (value is String) task.putString(key, value)
        }
        task.putString("action", action)
        RemoteInput.getResultsFromIntent(intent)?.getCharSequence(PushActions.REPLY_KEY)?.toString()?.let { task.putString("text", it) }

        try {
            context.startService(Intent(context, PushActionTaskService::class.java).putExtras(task))
            HeadlessJsTaskService.acquireWakeLockNow(context)
        } catch (e: Exception) {
            Log.w("NavigatorPushAction", "Could not hand the notification action to the app", e)
        }
    }
}
