package com.speakupai.nativeapp

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class SpeakUpFcmService : FirebaseMessagingService() {

    companion object {
        const val CHANNEL_CALLS = "speakup_incoming_calls"
        const val CHANNEL_MESSAGES = "speakup_chat_messages"
        const val CALL_NOTIF_ID = 9001
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(MainActivity.KEY_FCM_TOKEN, token)
            .apply()
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        val data = remoteMessage.data
        val type = data["type"] ?: "chat_message"
        val senderName = data["senderName"] ?: "SpeakUp Member"
        val senderId = data["senderId"] ?: ""
        val preview = data["preview"] ?: "New notification"
        val callType = data["callType"] ?: "audio"

        ensureNotificationChannels()

        if (type == "incoming_call") {
            showFullScreenIncomingCall(senderName, senderId, callType)
        } else {
            showChatNotification(senderName, senderId, preview)
        }
    }

    private fun ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        if (nm.getNotificationChannel(CHANNEL_CALLS) == null) {
            val ch = NotificationChannel(CHANNEL_CALLS, "Incoming Calls", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Full-screen ringing alerts for incoming Audio & Video calls"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 800, 500, 800)
                setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), null)
            }
            nm.createNotificationChannel(ch)
        }

        if (nm.getNotificationChannel(CHANNEL_MESSAGES) == null) {
            val ch = NotificationChannel(CHANNEL_MESSAGES, "Chat Messages", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Real-time WhatsApp-style chat messages"
                enableVibration(true)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun showFullScreenIncomingCall(senderName: String, senderId: String, callType: String) {
        val fullScreenIntent = Intent(this, IncomingCallActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("senderName", senderName)
            putExtra("senderId", senderId)
            putExtra("callType", callType)
        }
        val fullScreenPending = PendingIntent.getActivity(
            this, 100, fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_launcher_speakup)
            .setContentTitle(if (callType == "video") "📹 $senderName" else "📞 $senderName")
            .setContentText("Incoming ${if (callType == "video") "Video" else "Audio"} Call — Tap to Answer")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setAutoCancel(true)
            .setOngoing(true)
            .setFullScreenIntent(fullScreenPending, true)
            .setContentIntent(fullScreenPending)
            .build()

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(CALL_NOTIF_ID, notif)
    }

    private fun showChatNotification(senderName: String, senderId: String, preview: String) {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("peerId", senderId)
        }
        val pending = PendingIntent.getActivity(
            this, senderId.hashCode(), openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_launcher_speakup)
            .setContentTitle("💬 $senderName")
            .setContentText(preview)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()

        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify((System.currentTimeMillis() % 100000).toInt(), notif)
    }
}
