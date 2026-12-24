package expo.modules.floatingsos

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** The ongoing "bubble is on" notification, and the separate one that shows what an SOS did. */
object SosNotifications {
  const val ONGOING_ID = 7301
  private const val RESULT_ID = 7302
  private const val CALL_ID = 7303 // separate, so the SMS result stays visible
  private const val CHANNEL_ONGOING = "floating_sos"
  private const val CHANNEL_RESULT = "floating_sos_result"

  private fun createChannels(context: Context) {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(CHANNEL_ONGOING, "Floating SOS bubble", NotificationManager.IMPORTANCE_LOW))
    manager.createNotificationChannel(NotificationChannel(CHANNEL_RESULT, "SOS results", NotificationManager.IMPORTANCE_HIGH))
  }

  private fun openApp(context: Context): PendingIntent? =
    context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
      PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }

  private fun action(context: Context, action: String, requestCode: Int) = PendingIntent.getService(
    context, requestCode,
    Intent(context, FloatingSosService::class.java).setAction(action),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
  )

  fun ongoing(context: Context): Notification {
    createChannels(context)
    return NotificationCompat.Builder(context, CHANNEL_ONGOING)
      .setSmallIcon(R.drawable.ic_floating_sos)
      .setContentTitle("GuardianX Floating SOS is on")
      .setContentText("Tap the bubble, or SOS below, to alert your trusted contacts.")
      .setColor(FloatingSosStore(context).color)
      .setOngoing(true)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC) // SOS stays reachable on the lock screen
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setContentIntent(openApp(context))
      .addAction(0, "SOS", action(context, FloatingSosService.ACTION_SOS, 1))
      .addAction(0, "Turn off", action(context, FloatingSosService.ACTION_TURN_OFF, 2))
      .build()
  }

  fun showResult(context: Context, result: SosResult) {
    val title = when {
      result.total == 0 -> "SOS not sent"
      result.error == null -> "SOS sent to ${result.sent} of ${result.total} contacts"
      result.sent > 0 -> "SOS sent to only ${result.sent} of ${result.total} contacts"
      else -> "SOS NOT sent"
    }
    val advice = if (result.error != null && result.total > 0) ". Call 112 if you are in danger." else ""
    show(context, title, (result.error ?: "They received your location link.") + advice)
  }

  @SuppressLint("MissingPermission") // if notifications are not allowed, Android just ignores it
  fun show(context: Context, title: String, text: String, id: Int = RESULT_ID) {
    createChannels(context)
    val notification = NotificationCompat.Builder(context, CHANNEL_RESULT)
      .setSmallIcon(R.drawable.ic_floating_sos)
      .setContentTitle(title)
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setColor(FloatingSosStore(context).color)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(openApp(context))
      .build()
    runCatching { NotificationManagerCompat.from(context).notify(id, notification) }
  }

  fun showCallResult(context: Context, title: String, text: String) = show(context, title, text, CALL_ID)

  /** "Calling ... in 5 seconds" with a Cancel button, updated every second. */
  @SuppressLint("MissingPermission")
  fun showCallCountdown(context: Context, countdown: CallCountdown) {
    createChannels(context)
    val cancel = PendingIntent.getBroadcast(
      context, 3, Intent(context, CancelCallReceiver::class.java), PendingIntent.FLAG_IMMUTABLE,
    )
    val text = "${countdown.text} in ${countdown.secondsLeft} seconds"
    val notification = NotificationCompat.Builder(context, CHANNEL_RESULT)
      .setSmallIcon(R.drawable.ic_floating_sos)
      .setContentTitle(if (countdown.testMode) "TEST MODE: SOS call" else "SOS call")
      .setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setColor(FloatingSosStore(context).color)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOnlyAlertOnce(true)
      .setOngoing(true)
      .addAction(0, "CANCEL CALL", cancel)
      .build()
    runCatching { NotificationManagerCompat.from(context).notify(CALL_ID, notification) }
  }
}
