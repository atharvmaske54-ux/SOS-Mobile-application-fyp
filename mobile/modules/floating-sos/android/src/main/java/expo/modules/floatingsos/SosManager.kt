package expo.modules.floatingsos

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.Tasks
import org.json.JSONObject
import java.util.Collections
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** What happened. `error` is null only when every contact's SMS was sent. */
data class SosResult(
  val id: String,
  val source: String,
  val sent: Int,
  val total: Int,
  val error: String?,
  val location: Location? = null,
) {
  fun toMap(): Map<String, Any?> = mapOf(
    "id" to id, "source" to source, "sent" to sent, "total" to total, "error" to error,
    "latitude" to location?.latitude, "longitude" to location?.longitude,
  )
}

/**
 * The ONE place that sends an SOS. The bubble, the notification button and the app's own SOS
 * button (through FloatingSosModule) all call triggerSos(). Pure Kotlin: JavaScript is not needed.
 */
object SosManager {
  const val SOURCE_APP = "app" // the app's own SOS button: JavaScript saves the record itself

  private const val LOCATION_TIMEOUT_SECONDS = 10L
  private const val SMS_RESULT_TIMEOUT_SECONDS = 30L
  private const val OLD_LOCATION_MS = 2 * 60 * 1000L

  private val running = AtomicBoolean(false)

  /** Takes up to ~40 s, so call it from a background thread, never the main thread. */
  fun triggerSos(context: Context, source: String, knownLocation: Location? = null): SosResult {
    val app = context.applicationContext
    val store = FloatingSosStore(app)
    val id = "NSOS-${UUID.randomUUID()}"
    val phones = store.phones
    fun failed(reason: String) = SosResult(id, source, 0, phones.size, reason)

    if (phones.isEmpty()) return failed("Add trusted contacts in GuardianX")
    // Two quick presses must not send everything twice.
    if (!running.compareAndSet(false, true)) return failed("An SOS is already being sent")

    // Keep the processor awake if the screen turns off while we work.
    val wakeLock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "GuardianX:sos")
    wakeLock.acquire(60_000L)
    try {
      val location = knownLocation ?: findLocation(app)
      val problem = smsProblem(app)
      val result =
        if (problem != null) SosResult(id, source, 0, phones.size, problem, location)
        else sendToAll(app, id, source, phones, location)

      // Saved first, then announced: if JavaScript is not running the record simply waits here
      // and is uploaded the next time the app opens.
      if (source != SOURCE_APP) {
        store.addPending(JSONObject(result.toMap()).put("userId", store.userId).put("timestamp", System.currentTimeMillis()))
        FloatingSosModule.emitSos()
      }
      // SMS first, then the call (even if the SMS failed: the call may still work).
      // Exception: when the app's own button could not send, the app opens the messaging app
      // first and starts the call after the user comes back from it.
      if (result.sent > 0 || source != SOURCE_APP) SosCallManager.startAfterSos(app, id, location)
      return result
    } catch (e: Exception) {
      return failed("SOS could not be sent (${e.javaClass.simpleName})")
    } finally {
      if (wakeLock.isHeld) wakeLock.release()
      running.set(false)
    }
  }

  // ---- Step 1: location ----

  /** High-accuracy position within 10 seconds, otherwise the last known one, otherwise null. */
  @SuppressLint("MissingPermission") // checked in the first line
  private fun findLocation(context: Context): Location? {
    if (!hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) &&
      !hasPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION)
    ) return null
    val client = LocationServices.getFusedLocationProviderClient(context)
    val request = CurrentLocationRequest.Builder()
      .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
      .setDurationMillis(LOCATION_TIMEOUT_SECONDS * 1000)
      .build()
    val fresh = runCatching {
      Tasks.await(client.getCurrentLocation(request, null), LOCATION_TIMEOUT_SECONDS + 1, TimeUnit.SECONDS)
    }.getOrNull()
    return fresh ?: lastLocation(context)
  }

  /** The phone's last known position, without waiting for GPS. Call from a background thread. */
  @SuppressLint("MissingPermission") // a missing permission is caught and gives null
  fun lastLocation(context: Context): Location? = runCatching {
    Tasks.await(LocationServices.getFusedLocationProviderClient(context).lastLocation, 2, TimeUnit.SECONDS)
  }.getOrNull()

  private fun message(location: Location?): String {
    if (location == null) return "EMERGENCY: I need help. My location is not available right now. (sent from GuardianX)"
    // Double.toString always uses a dot and plain digits, whatever the phone's language is.
    val link = "https://maps.google.com/?q=${location.latitude},${location.longitude}"
    val ageMs = System.currentTimeMillis() - location.time
    // Be honest when only an old position was available.
    val age = if (ageMs > OLD_LOCATION_MS) " (last known, ${ageMs / 60000} min ago)" else ""
    return "EMERGENCY: I need help. My location: $link$age (sent from GuardianX)"
  }

  // ---- Step 2: SMS ----

  /** A reason why no SMS can be sent at all, or null when everything looks fine. */
  private fun smsProblem(context: Context): String? {
    if (!hasPermission(context, Manifest.permission.SEND_SMS)) return "SMS permission is not allowed"
    if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)) return "This device cannot send SMS"
    // Some phones report "no SIM" while airplane mode is on, so check that first.
    return if (hasSim(context)) null else if (airplaneMode(context)) "Airplane mode is on" else "No working SIM card found"
  }

  fun hasSim(context: Context): Boolean {
    val telephony = context.getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
    @Suppress("DEPRECATION")
    return if (Build.VERSION.SDK_INT >= 26) (0 until telephony.phoneCount).any { telephony.getSimState(it) == TelephonyManager.SIM_STATE_READY }
    else telephony.simState == TelephonyManager.SIM_STATE_READY
  }

  fun airplaneMode(context: Context) =
    Settings.Global.getInt(context.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) == 1

  private fun smsManager(context: Context): SmsManager {
    // On dual-SIM phones set to "ask every time" there is no default SMS SIM; use the calls or data SIM.
    val sim = listOf(
      SubscriptionManager.getDefaultSmsSubscriptionId(),
      SubscriptionManager.getDefaultVoiceSubscriptionId(),
      SubscriptionManager.getDefaultDataSubscriptionId(),
    ).firstOrNull { it != SubscriptionManager.INVALID_SUBSCRIPTION_ID }

    @Suppress("DEPRECATION")
    return when {
      Build.VERSION.SDK_INT >= 31 -> {
        val manager = context.getSystemService(SmsManager::class.java)
        if (sim != null) manager.createForSubscriptionId(sim) else manager
      }
      sim != null -> SmsManager.getSmsManagerForSubscriptionId(sim)
      else -> SmsManager.getDefault()
    }
  }

  /** Sends to every contact and waits for Android to report whether each SMS really left the phone. */
  private fun sendToAll(context: Context, id: String, source: String, phones: List<String>, location: Location?): SosResult {
    val sms = smsManager(context)
    val parts = sms.divideMessage(message(location))
    val done = CountDownLatch(phones.size * parts.size)
    // Contacts with at least one reported part, and contacts with a failed part.
    val okParts = Collections.synchronizedList(mutableListOf<Int>())
    val errors = Collections.synchronizedMap(mutableMapOf<Int, String>())

    // Each part of each SMS reports back here. The action is unique, so reports cannot mix.
    val action = "${context.packageName}.SMS_SENT.$id"
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(c: Context, intent: Intent) {
        val contact = intent.getIntExtra("contact", -1)
        if (resultCode == Activity.RESULT_OK) okParts.add(contact) else errors[contact] = smsError(context, resultCode)
        done.countDown()
      }
    }
    ContextCompat.registerReceiver(context, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
    try {
      phones.forEachIndexed { contact, phone ->
        val reports = ArrayList(parts.indices.map { part ->
          PendingIntent.getBroadcast(
            context, contact * 100 + part,
            Intent(action).setPackage(context.packageName).putExtra("contact", contact),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT,
          )
        })
        try {
          sms.sendMultipartTextMessage(phone, null, parts, reports, null)
        } catch (e: Exception) { // e.g. an invalid number: carry on with the other contacts
          errors[contact] = "Invalid number or SMS blocked"
          repeat(parts.size) { done.countDown() }
        }
      }
      done.await(SMS_RESULT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    } finally {
      context.unregisterReceiver(receiver)
    }

    val okCounts = synchronized(okParts) { okParts.groupingBy { it }.eachCount() }
    val sent = phones.indices.count { okCounts[it] == parts.size }
    val error = when {
      sent == phones.size -> null
      errors.isNotEmpty() -> synchronized(errors) { errors.values.first() }
      else -> "No confirmation from the mobile network"
    }
    return SosResult(id, source, sent, phones.size, error, location)
  }

  private fun smsError(context: Context, code: Int): String = when {
    airplaneMode(context) -> "Airplane mode is on"
    code == SmsManager.RESULT_ERROR_RADIO_OFF || code == SmsManager.RESULT_ERROR_NO_SERVICE -> "No mobile signal"
    code == SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "Too many SMS sent; Android blocked it"
    else -> "The network refused the SMS (check balance)"
  }

  fun hasPermission(context: Context, name: String) =
    ContextCompat.checkSelfPermission(context, name) == PackageManager.PERMISSION_GRANTED
}
