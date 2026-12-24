package expo.modules.floatingsos

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.telephony.PhoneNumberUtils
import android.telephony.TelephonyManager
import org.json.JSONObject
import java.util.UUID

/** Who will be called. `error` is the reason why no call is possible, or null. */
data class CallPlan(
  val target: String, // "contact", "police" or a helpline number such as "103"
  val label: String,
  val number: String,
  val dialOnly: Boolean, // emergency number: only open the dialer, the user presses Call
  val testMode: Boolean,
  val error: String? = null,
) {
  /** e.g. "Calling Andheri Police Station (1.2 km)" */
  val text: String
    get() = (if (testMode) "TEST MODE: " else "") +
      (if (dialOnly) "Opening the dialer for " else "Calling ") +
      (if (testMode) "the test helpline instead of $label" else label)
}

/** What the countdown card and notification show. null means no countdown is running. */
data class CallCountdown(val text: String, val secondsLeft: Int, val testMode: Boolean)

/**
 * The automatic phone call after an SOS. SosManager.triggerSos() starts it, so the app's SOS button,
 * the notification and the bubble all get it. Pure Kotlin: works without JavaScript.
 */
object SosCallManager {
  const val TARGET_NONE = "none"
  private const val COUNTDOWN_SECONDS = 5
  private const val MAX_STATION_KM = 25.0 // farther away = the user is not in Mumbai

  private val HELPLINES = mapOf(
    "112" to "Emergency 112", "103" to "Women helpline 103", "1091" to "Women helpline 1091",
    "100" to "Police 100", "108" to "Ambulance 108",
  )
  // Always "dialer only", even if this phone's own emergency list is incomplete.
  private val ALWAYS_DIAL_ONLY = setOf("112", "100", "101", "102", "108")

  private val main = Handler(Looper.getMainLooper())
  private var cancelCurrent: (() -> Unit)? = null // set only while a countdown runs

  /** The bubble service shows the countdown on top of other apps while it is running. */
  var overlay: ((CallCountdown?) -> Unit)? = null

  // ---------- Which number? ----------

  /**
   * The ONLY place that chooses a number. In test mode the real number never leaves this function:
   * it is replaced by the user's "Test helpline" number, or the call is refused.
   */
  fun plan(context: Context, target: String, location: Location?): CallPlan {
    val store = FloatingSosStore(context)
    var label = HELPLINES[target] ?: target
    var number = target
    var error: String? = null

    when (target) {
      "contact" -> {
        number = store.phones.firstOrNull() ?: "" // the server lists the primary contact first
        label = store.primaryName.ifEmpty { "your primary contact" }
        if (number.isEmpty()) error = "Add trusted contacts in GuardianX"
      }
      "police" -> {
        val station = location?.let { nearestStation(store.stations, it) }
        number = station?.phone ?: ""
        label = station?.let { "${it.name} (%.1f km)".format(java.util.Locale.US, it.km) } ?: "the nearest police station"
        if (location == null) error = "Your location is not known, so the nearest police station could not be chosen"
        else if (station == null) error = "No Mumbai police station within ${MAX_STATION_KM.toInt()} km"
      }
    }

    val dialOnly = error == null && isEmergency(context, number)
    if (store.testMode) {
      number = store.testNumber
      error = error ?: testNumberProblem(context, number)
    }
    return CallPlan(target, label, number, dialOnly, store.testMode, error)
  }

  private data class Station(val name: String, val phone: String, val km: Double)

  private fun nearestStation(stations: List<JSONObject>, from: Location): Station? = stations
    .filter { it.optString("phone").isNotEmpty() }
    .map {
      val metres = FloatArray(1)
      Location.distanceBetween(from.latitude, from.longitude, it.getDouble("latitude"), it.getDouble("longitude"), metres)
      Station(it.getString("name"), it.getString("phone"), metres[0] / 1000.0)
    }
    .minByOrNull { it.km }
    ?.takeIf { it.km <= MAX_STATION_KM }

  /** 112 and everything Android treats as an emergency number. If Android cannot say, play safe. */
  private fun isEmergency(context: Context, number: String): Boolean {
    if (number in ALWAYS_DIAL_ONLY) return true
    return runCatching {
      if (Build.VERSION.SDK_INT >= 29) (context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager).isEmergencyNumber(number)
      else @Suppress("DEPRECATION") PhoneNumberUtils.isEmergencyNumber(number)
    }.getOrDefault(true)
  }

  /** The test number must be an ordinary phone, never a helpline or a police station. */
  fun testNumberProblem(context: Context, number: String): String? {
    val lastTen = number.filter { it.isDigit() }.takeLast(10)
    return when {
      number.isEmpty() -> "TEST MODE is on: enter a test helpline number first"
      lastTen.length < 10 || isEmergency(context, number) -> "The test number must be a normal 10-digit phone number"
      FloatingSosStore(context).stations.any { it.optString("phone").takeLast(10) == lastTen } -> "This is a real police station number. Use a teammate's phone"
      else -> null
    }
  }

  // ---------- Countdown ----------

  /** Called after the SMS step. Returns at once; the countdown runs on the main thread. */
  fun startAfterSos(context: Context, sosId: String, location: Location?) {
    val app = context.applicationContext
    val target = FloatingSosStore(app).callTarget
    if (target == TARGET_NONE) return
    main.post {
      if (cancelCurrent != null) return@post // one call at a time
      val plan = plan(app, target, location)
      val problem = callProblem(app, plan)
      if (problem != null) {
        finish(app, sosId, plan, "failed: $problem", "Call not made", problem)
        return@post
      }
      // Keep the processor awake: with the screen off the countdown would stop.
      val wakeLock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GuardianX:sosCall")
      wakeLock.acquire((COUNTDOWN_SECONDS + 5) * 1000L)

      var left = COUNTDOWN_SECONDS
      val tick = object : Runnable {
        override fun run() {
          if (left == 0) {
            cancelCurrent = null
            // Planned again at the last moment, in case test mode was just switched on.
            place(app, sosId, plan(app, target, location))
            if (wakeLock.isHeld) wakeLock.release()
            return
          }
          show(app, CallCountdown(plan.text, left, plan.testMode))
          left--
          main.postDelayed(this, 1000)
        }
      }
      cancelCurrent = {
        cancelCurrent = null
        main.removeCallbacks(tick)
        if (wakeLock.isHeld) wakeLock.release()
        finish(app, sosId, plan, "cancelled", "Call cancelled", "No call was made. Your SOS message is not affected.")
      }
      tick.run()
    }
  }

  fun cancel() {
    main.post { cancelCurrent?.invoke() }
  }

  /** One-tap buttons on the SOS screen: always the dialer, so the user presses Call. */
  fun openDialer(context: Context, target: String): String? {
    val location = if (target == "police") SosManager.lastLocation(context) else null
    val plan = plan(context, target, location)
    if (plan.error != null) {
      log(context, null, plan, "failed: ${plan.error}")
      return plan.error
    }
    return launch(context, Intent.ACTION_DIAL, plan).also { log(context, null, plan, if (it == null) "dialer opened" else "failed: $it") }
  }

  // ---------- Calling ----------

  /** A reason why the call cannot work, or null. The dialer needs neither permission nor SIM check. */
  private fun callProblem(context: Context, plan: CallPlan): String? = when {
    plan.error != null -> plan.error
    !context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) -> "This device cannot make calls"
    plan.dialOnly -> null
    SosManager.airplaneMode(context) -> "Airplane mode is on"
    !SosManager.hasSim(context) -> "No working SIM card found"
    !SosManager.hasPermission(context, Manifest.permission.CALL_PHONE) -> "Phone call permission is not allowed"
    else -> null
  }

  private fun place(context: Context, sosId: String, plan: CallPlan) {
    val problem = callProblem(context, plan) ?: launch(context, if (plan.dialOnly) Intent.ACTION_DIAL else Intent.ACTION_CALL, plan)
    when {
      problem != null -> finish(context, sosId, plan, "failed: $problem", "Call not made", problem)
      // Android does not tell us whether somebody answered, so we only claim what we know.
      plan.dialOnly -> finish(context, sosId, plan, "dialer opened", "Press Call in the dialer", plan.text)
      else -> finish(context, sosId, plan, "call started", "Call started", plan.text)
    }
  }

  private fun launch(context: Context, action: String, plan: CallPlan): String? = runCatching {
    context.startActivity(Intent(action, Uri.fromParts("tel", plan.number, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }.fold({ null }, { "The phone app could not be opened" })

  // ---------- Showing and logging ----------

  private fun show(context: Context, countdown: CallCountdown) {
    overlay?.invoke(countdown)
    SosNotifications.showCallCountdown(context, countdown)
    FloatingSosModule.emitCall(countdown, overlay != null, null, null)
  }

  private fun finish(context: Context, sosId: String, plan: CallPlan, result: String, title: String, text: String) {
    log(context, sosId, plan, result)
    overlay?.invoke(null)
    val shownTitle = if (plan.testMode && !title.startsWith("TEST")) "TEST MODE: $title" else title
    SosNotifications.showCallResult(context, shownTitle, text) // separate from the SMS result
    FloatingSosModule.emitCall(null, overlay != null, shownTitle, text)
    FloatingSosModule.emitSos() // the app uploads the log entry if it is running
  }

  private fun log(context: Context, sosId: String?, plan: CallPlan, result: String) {
    FloatingSosStore(context).addCallLog(
      JSONObject()
        .put("id", "CALL-${UUID.randomUUID()}").put("sosId", sosId ?: JSONObject.NULL)
        .put("target", plan.target).put("label", plan.label).put("number", plan.number)
        .put("testMode", plan.testMode).put("time", System.currentTimeMillis()).put("result", result)
        .put("userId", FloatingSosStore(context).userId)
        .put("uploaded", sosId == null) // button taps outside an SOS stay on the phone
    )
  }
}

/** "Cancel call" button in the notification. */
class CancelCallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = SosCallManager.cancel()
}
