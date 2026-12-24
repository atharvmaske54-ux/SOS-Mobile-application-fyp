package expo.modules.floatingsos

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.location.Location
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray

/** The bridge to JavaScript (src/services/floatingSosService.ts). Contains no SOS logic itself. */
class FloatingSosModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("FloatingSos")

    // onSos: a new SOS record is waiting. onStateChange: the bubble was turned on or off.
    // onCall: the call countdown changed or ended.
    Events("onSos", "onStateChange", "onCall")

    OnCreate { instance = this@FloatingSosModule }
    OnDestroy { if (instance === this@FloatingSosModule) instance = null }

    // The bubble was on but Android stopped it (reboot, battery saver): bring it back.
    OnActivityEntersForeground {
      if (FloatingSosStore(context).enabled && !FloatingSosService.isRunning) startBubble(context)
    }

    Function("getState") {
      val store = FloatingSosStore(context)
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      mapOf(
        "enabled" to store.enabled,
        "running" to FloatingSosService.isRunning,
        "autoStartNavigation" to store.autoStartNavigation,
        "canDrawOverlays" to Settings.canDrawOverlays(context),
        "ignoresBatteryOptimizations" to power.isIgnoringBatteryOptimizations(context.packageName),
        "contacts" to store.phones.size,
      )
    }

    // keepOn = the Settings switch; false = only while navigation is open.
    // Returns null when started, or the reason why not.
    Function("start") { keepOn: Boolean, color: String ->
      val store = FloatingSosStore(context)
      runCatching { store.color = Color.parseColor(color) }
      val problem = startBubble(context)
      if (problem == null && keepOn) store.enabled = true
      problem
    }

    Function("stop") {
      FloatingSosStore(context).enabled = false
      stopBubble(context)
    }

    Function("setAutoStartNavigation") { on: Boolean ->
      FloatingSosStore(context).autoStartNavigation = on
    }

    Function("syncContacts") { phones: List<String>, primaryName: String, userId: String? ->
      FloatingSosStore(context).saveContacts(phones, primaryName, userId)
    }

    Function("clearUser") {
      FloatingSosStore(context).clearUser()
      stopBubble(context)
    }

    // The app's own SOS button. Async functions already run off the main thread.
    AsyncFunction("triggerSos") { source: String, latitude: Double?, longitude: Double? ->
      val known = if (latitude == null || longitude == null) null else Location("app").apply {
        this.latitude = latitude
        this.longitude = longitude
        time = System.currentTimeMillis()
      }
      SosManager.triggerSos(context, source, known).toMap()
    }

    // JSON text, one entry per SOS that is not on the server yet.
    Function("getPending") { FloatingSosStore(context).pending().map { it.toString() } }
    Function("removePending") { id: String -> FloatingSosStore(context).removePending(id) }

    // ---- Call after SOS ----
    Function("getCallSettings") {
      val store = FloatingSosStore(context)
      mapOf("target" to store.callTarget, "testMode" to store.testMode, "testNumber" to store.testNumber)
    }
    Function("setCallTarget") { target: String -> FloatingSosStore(context).callTarget = target }
    Function("setTestMode") { on: Boolean -> FloatingSosStore(context).testMode = on }
    // Returns null when saved, or the reason why this number is refused.
    Function("setTestNumber") { number: String ->
      val clean = number.filter { it.isDigit() || it == '+' }
      SosCallManager.testNumberProblem(context, clean).also { if (it == null) FloatingSosStore(context).testNumber = clean }
    }
    // JSON text of [{ id, name, phone, latitude, longitude }]
    Function("syncStations") { json: String ->
      val list = JSONArray(json)
      if (list.length() > 0) FloatingSosStore(context).stations = List(list.length()) { list.getJSONObject(it) }
    }
    // Which station or number would be used now? Nothing is called.
    AsyncFunction("previewCall") { target: String ->
      val plan = SosCallManager.plan(context, target, if (target == "police") SosManager.lastLocation(context) else null)
      mapOf("label" to plan.label, "text" to plan.text, "error" to plan.error)
    }
    // SOS screen buttons. Returns null, or the reason why the dialer was not opened.
    AsyncFunction("openDialer") { target: String -> SosCallManager.openDialer(context, target) }
    // Used only when the SMS went through the messaging app instead of triggerSos().
    AsyncFunction("startCallAfterSos") { SosCallManager.startAfterSos(context, "APP-${System.currentTimeMillis()}", SosManager.lastLocation(context)) }
    Function("cancelCall") { SosCallManager.cancel() }
    Function("getCallLog") { FloatingSosStore(context).callLog().map { it.toString() } }
    Function("markCallUploaded") { id: String -> FloatingSosStore(context).markCallUploaded(id) }

    Function("openOverlaySettings") { openSettings(Settings.ACTION_MANAGE_OVERLAY_PERMISSION) }
    Function("requestIgnoreBattery") {
      @SuppressLint("BatteryLife") // allowed for safety apps; the user still decides in the dialog
      val action = Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
      openSettings(action)
    }
  }

  private fun openSettings(action: String) {
    val intent = Intent(action, Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    // Some phones miss a settings page; the app's own page always exists.
    runCatching { context.startActivity(intent) }.onFailure {
      context.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }
  }

  companion object {
    // Set only while JavaScript is loaded.
    @Volatile private var instance: FloatingSosModule? = null

    fun emitSos() = emit("onSos", emptyMap())
    fun emitState(running: Boolean) = emit("onStateChange", mapOf("running" to running))

    /** countdown = null means finished; then title and text say what happened. */
    fun emitCall(countdown: CallCountdown?, onOverlay: Boolean, title: String?, text: String?) = emit(
      "onCall",
      mapOf(
        "active" to (countdown != null), "onOverlay" to onOverlay, "text" to (countdown?.text ?: text),
        "secondsLeft" to (countdown?.secondsLeft ?: 0), "testMode" to (countdown?.testMode ?: false), "title" to title,
      ),
    )

    // Records are already saved natively, so a lost event is harmless.
    private fun emit(name: String, body: Map<String, Any?>) {
      runCatching { instance?.sendEvent(name, body) }
    }

    /** Only called while the app is open. Returns null on success, otherwise the reason. */
    private fun startBubble(context: Context): String? {
      if (!Settings.canDrawOverlays(context)) return "Allow \"Display over other apps\" first."
      if (!SosManager.hasPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)) return "Allow precise location first."
      return runCatching { context.startService(Intent(context, FloatingSosService::class.java)) }
        .fold({ null }, { "Android did not allow the bubble to start. Open GuardianX and try again." })
    }

    private fun stopBubble(context: Context) {
      context.stopService(Intent(context, FloatingSosService::class.java))
    }
  }
}
