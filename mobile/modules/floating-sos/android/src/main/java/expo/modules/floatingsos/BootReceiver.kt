package expo.modules.floatingsos

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.core.content.ContextCompat

/**
 * Puts the bubble back after the phone restarts, only if the user had it switched on.
 *
 * Android limit: from Android 10 a location service started while the app is closed needs
 * "Allow all the time" location (from Android 14 it is refused without it). In that case we show
 * a notification instead; opening GuardianX brings the bubble back.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Intent.ACTION_BOOT_COMPLETED || !FloatingSosStore(context).enabled) return
    val allTheTime = Build.VERSION.SDK_INT < 29 ||
      SosManager.hasPermission(context, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
    val canStart = Settings.canDrawOverlays(context) && allTheTime &&
      SosManager.hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)

    val started = canStart && runCatching {
      ContextCompat.startForegroundService(context, Intent(context, FloatingSosService::class.java))
    }.isSuccess
    if (!started) FloatingSosService.askToReopen(context)
  }
}
