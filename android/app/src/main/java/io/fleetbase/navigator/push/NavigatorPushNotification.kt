package io.fleetbase.navigator.push

import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.os.Bundle
import com.wix.reactnativenotifications.core.AppLaunchHelper
import com.wix.reactnativenotifications.core.AppLifecycleFacade
import com.wix.reactnativenotifications.core.JsIOHelper
import com.wix.reactnativenotifications.core.notification.PushNotification

/**
 * react-native-notifications' notification, with Navigator's buttons on the
 * categories that have them (see [PushActions]). Everything else is posted exactly
 * as the library posts it.
 */
class NavigatorPushNotification(
    context: Context,
    bundle: Bundle,
    facade: AppLifecycleFacade,
    launchHelper: AppLaunchHelper,
    jsIOHelper: JsIOHelper,
) : PushNotification(context, bundle, facade, launchHelper, jsIOHelper) {

    private val data: Bundle get() = mNotificationProps.asBundle()

    override fun getNotificationBuilder(intent: PendingIntent): Notification.Builder {
        val builder = super.getNotificationBuilder(intent)
        val bundle = data
        val category = PushActions.categoryOf(bundle) ?: return builder
        PushActions.decorate(mContext, builder, bundle, category, PushActions.notificationIdOf(bundle), intent)
        return builder
    }

    override fun createNotificationId(notification: Notification): Int {
        val bundle = data
        return if (PushActions.categoryOf(bundle) != null) PushActions.notificationIdOf(bundle) else super.createNotificationId(notification)
    }
}
