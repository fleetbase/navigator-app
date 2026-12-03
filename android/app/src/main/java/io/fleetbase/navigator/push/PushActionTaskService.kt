package io.fleetbase.navigator.push

import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/** Runs the JavaScript task `NavigatorPushAction` (registered in index.native.tsx) for a notification button. */
class PushActionTaskService : HeadlessJsTaskService() {
    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        val extras = intent?.extras ?: return null
        // Allowed in the foreground too: the driver may answer from the shade with the app open.
        return HeadlessJsTaskConfig("NavigatorPushAction", Arguments.fromBundle(extras), 30_000L, true)
    }
}
