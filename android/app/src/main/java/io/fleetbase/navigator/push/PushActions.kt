package io.fleetbase.navigator.push

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import io.fleetbase.navigator.R

/**
 * Notifications the driver answers without opening the app (design s195, Live
 * Activity idea C): "Arrived at waypoint 4?" with Yes / Not yet, a dispatch
 * message with an inline reply, and a job offer with Accept / Decline and its own
 * countdown.
 *
 * The push (or the app's own local notification, for an arrival) names its
 * category; this adds the matching buttons. A button runs [PushActionReceiver],
 * which hands the answer to the app's JavaScript as a headless task, so the app is
 * not brought to the front.
 */
object PushActions {
    const val CHANNEL_ID = "navigator_actions"
    const val EXTRA_ACTION = "navigatorAction"
    const val EXTRA_NOTIFICATION_ID = "navigatorNotificationId"
    const val REPLY_KEY = "navigatorReply"
    private const val PREFS = "navigator_push_actions"

    const val CATEGORY_ARRIVAL = "waypoint_arrival"
    const val CATEGORY_ARRIVAL_OPEN = "waypoint_arrival_open"
    const val CATEGORY_OFFER = "order_ping"
    const val CATEGORY_CHAT = "chat_message_received"

    const val ARRIVAL_YES = "navigator.arrival.yes"
    const val ARRIVAL_NOT_YET = "navigator.arrival.notyet"
    const val OFFER_ACCEPT = "navigator.offer.accept"
    const val OFFER_DECLINE = "navigator.offer.decline"
    const val CHAT_REPLY = "navigator.chat.reply"

    val CATEGORIES = setOf(CATEGORY_ARRIVAL, CATEGORY_ARRIVAL_OPEN, CATEGORY_OFFER, CATEGORY_CHAT)

    fun categoryOf(data: Bundle): String? = data.getString("category")?.takeIf { it in CATEGORIES }

    /** The same id for the same thing, so a repeat replaces rather than stacks, and a button can clear it. */
    fun notificationIdOf(data: Bundle): Int {
        data.getString("notification_id")?.toIntOrNull()?.let { return it }
        val key = listOf(data.getString("category"), data.getString("type"), data.getString("id")).joinToString(":")
        return key.hashCode() and 0x7fffffff
    }

    /** The driver's language when the app has said it (see NavigatorPushActionsModule), else the English fallback. */
    fun label(context: Context, key: String, fallback: Int): String {
        val saved = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("label.$key", null)
        return if (saved.isNullOrBlank()) context.getString(fallback) else saved
    }

    fun saveLabels(context: Context, labels: Map<String, String>) {
        val editor = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
        for ((key, value) in labels) editor.putString("label.$key", value)
        editor.apply()
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val name = label(context, "channel", R.string.push_channel_name)
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) {
            if (existing.name != name) {
                existing.name = name
                manager.createNotificationChannel(existing)
            }
            return
        }
        val channel = NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_HIGH)
        channel.description = context.getString(R.string.push_channel_description)
        manager.createNotificationChannel(channel)
    }

    /** Adds the category's buttons (and, for an offer, its countdown) to a notification being built. */
    fun decorate(context: Context, builder: Notification.Builder, data: Bundle, category: String, notificationId: Int, contentIntent: PendingIntent) {
        ensureChannel(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setChannelId(CHANNEL_ID)
        builder.setPriority(Notification.PRIORITY_HIGH)
        data.getString("body")?.let { builder.setStyle(Notification.BigTextStyle().bigText(it)) }

        when (category) {
            CATEGORY_ARRIVAL -> {
                builder.addAction(action(context, data, notificationId, ARRIVAL_NOT_YET, label(context, "arrivalNotYet", R.string.push_arrival_not_yet)))
                builder.addAction(action(context, data, notificationId, ARRIVAL_YES, label(context, "arrivalYes", R.string.push_arrival_yes)))
            }
            CATEGORY_ARRIVAL_OPEN -> {
                // The waypoint needs proof (or is not on a route), so "yes" opens it rather than marking it.
                builder.addAction(action(context, data, notificationId, ARRIVAL_NOT_YET, label(context, "arrivalNotYet", R.string.push_arrival_not_yet)))
                builder.addAction(Notification.Action.Builder(null, label(context, "arrivalOpen", R.string.push_arrival_open), contentIntent).build())
            }
            CATEGORY_OFFER -> {
                builder.setSubText(label(context, "offerKind", R.string.push_offer_kind))
                builder.setCategory(Notification.CATEGORY_RECOMMENDATION)
                countdown(builder, data.getString("expires_at"))
                builder.addAction(action(context, data, notificationId, OFFER_DECLINE, label(context, "offerDecline", R.string.push_offer_decline)))
                builder.addAction(action(context, data, notificationId, OFFER_ACCEPT, label(context, "offerAccept", R.string.push_offer_accept)))
            }
            CATEGORY_CHAT -> {
                builder.setCategory(Notification.CATEGORY_MESSAGE)
                val input = RemoteInput.Builder(REPLY_KEY)
                    .setLabel(label(context, "chatPlaceholder", R.string.push_chat_placeholder))
                    .setChoices(
                        arrayOf(
                            label(context, "chatOnMyWay", R.string.push_chat_on_my_way),
                            label(context, "chatThanks", R.string.push_chat_thanks),
                            label(context, "chatRunningLate", R.string.push_chat_running_late),
                        )
                    )
                    .build()
                val reply = Notification.Action.Builder(null, label(context, "chatReply", R.string.push_chat_reply), pendingAction(context, data, notificationId, CHAT_REPLY, mutable = true))
                    .addRemoteInput(input)
                    .setAllowGeneratedReplies(true)
                    .build()
                builder.addAction(reply)
            }
        }
    }

    /** The offer's own expiry, counted down on the notification and cleared when it passes. */
    private fun countdown(builder: Notification.Builder, expiresAt: String?) {
        val at = parseTime(expiresAt) ?: return
        val left = at - System.currentTimeMillis()
        if (left <= 0) return
        builder.setShowWhen(true)
        builder.setWhen(at)
        builder.setUsesChronometer(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) builder.setChronometerCountDown(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(left)
    }

    private fun parseTime(value: String?): Long? {
        if (value.isNullOrBlank()) return null
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                java.time.OffsetDateTime.parse(value).toInstant().toEpochMilli()
            } else {
                null
            }
        } catch (e: Exception) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) java.time.Instant.parse(value).toEpochMilli() else null
            } catch (e2: Exception) {
                null
            }
        }
    }

    private fun action(context: Context, data: Bundle, notificationId: Int, id: String, title: String): Notification.Action =
        Notification.Action.Builder(null, title, pendingAction(context, data, notificationId, id, mutable = false)).build()

    private fun pendingAction(context: Context, data: Bundle, notificationId: Int, id: String, mutable: Boolean): PendingIntent {
        val intent = Intent(context, PushActionReceiver::class.java)
            .setAction("io.fleetbase.navigator.PUSH_ACTION.$id")
            .putExtras(stringsOf(data))
            .putExtra(EXTRA_ACTION, id)
            .putExtra(EXTRA_NOTIFICATION_ID, notificationId)
        var flags = PendingIntent.FLAG_UPDATE_CURRENT
        flags = flags or if (mutable && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE
        return PendingIntent.getBroadcast(context, (notificationId.toString() + id).hashCode(), intent, flags)
    }

    /** Only the push's own string fields travel with a button: they are what the answer needs. */
    private fun stringsOf(data: Bundle): Bundle {
        val out = Bundle()
        for (key in data.keySet()) {
            if (key.startsWith("google.") || key.startsWith("gcm.")) continue
            val value = data.get(key)
            if (value is String) out.putString(key, value)
        }
        return out
    }
}
