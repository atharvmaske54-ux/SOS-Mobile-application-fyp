package expo.modules.floatingsos

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.ServiceCompat
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Foreground service that draws the SOS bubble over other apps with WindowManager.
 * It keeps working when the app is in the background or was swiped away.
 */
class FloatingSosService : Service() {
  companion object {
    const val ACTION_SOS = "expo.modules.floatingsos.SOS"
    const val ACTION_TURN_OFF = "expo.modules.floatingsos.TURN_OFF"
    private const val BUBBLE_DP = 56
    private const val COUNTDOWN_SECONDS = 3

    @Volatile var isRunning = false
      private set

    fun askToReopen(context: Context) = SosNotifications.show(
      context, "Floating SOS is paused", "Android stopped the bubble. Tap here to open GuardianX and bring it back.",
    )
  }

  private lateinit var windows: WindowManager
  private lateinit var store: FloatingSosStore
  private val main = Handler(Looper.getMainLooper())

  private var bubble: View? = null
  private lateinit var bubblePosition: WindowManager.LayoutParams
  private var closeTarget: View? = null
  private var countdown: View? = null // the SOS or call countdown card
  private var callTitle: TextView? = null // set only while the card shows a call

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    windows = getSystemService(Context.WINDOW_SERVICE) as WindowManager
    store = FloatingSosStore(this)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // First thing: become a foreground service. Android can refuse this (e.g. location was
    // turned off for the app, or a restart in the background), so it must never crash.
    try {
      if (!isRunning) {
        val type = if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        ServiceCompat.startForeground(this, SosNotifications.ONGOING_ID, SosNotifications.ongoing(this), type)
      }
      if (bubble == null) showBubble()
    } catch (e: Exception) {
      if (intent?.action == ACTION_SOS) sendSos("notification") // an SOS is always attempted
      else if (store.enabled) askToReopen(this)
      stopSelf()
      return START_NOT_STICKY
    }
    if (!isRunning) {
      isRunning = true
      SosCallManager.overlay = ::showCallCountdown
      FloatingSosModule.emitState(true)
    }

    when (intent?.action) {
      ACTION_SOS -> sendSos("notification")
      ACTION_TURN_OFF -> turnOff()
    }
    // If Android kills the service to free memory, restart it only when the user's switch is on.
    return if (store.enabled) START_STICKY else START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // App swiped away: navigation has ended, so a bubble shown only for the trip closes too.
    // The user's own bubble (Settings switch on) stays.
    if (!store.enabled) stopSelf()
  }

  override fun onDestroy() {
    SosCallManager.overlay = null
    main.removeCallbacksAndMessages(null)
    listOf(bubble, closeTarget, countdown).forEach(::remove)
    bubble = null
    isRunning = false
    FloatingSosModule.emitState(false)
    super.onDestroy()
  }

  /** The user hid the bubble or pressed "Turn off": the Settings switch goes off too. */
  private fun turnOff() {
    store.enabled = false
    stopSelf()
  }

  // ---------- SOS ----------

  private fun sendSos(source: String) {
    toast("Sending SOS…")
    Thread {
      val result = SosManager.triggerSos(this, source)
      SosNotifications.showResult(this, result)
      main.post {
        toast(if (result.sent > 0) "SOS sent to ${result.sent} of ${result.total} contacts" else "SOS not sent: ${result.error}")
      }
    }.start()
  }

  private fun toast(text: String) = Toast.makeText(applicationContext, text, Toast.LENGTH_LONG).show()

  // ---------- Bubble ----------

  private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

  @Suppress("DEPRECATION")
  private fun overlayParams(width: Int, height: Int, position: Int, extraFlags: Int = 0) = WindowManager.LayoutParams(
    width, height,
    if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE,
    // Not focusable: the app underneath keeps its keyboard and back button.
    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or extraFlags,
    PixelFormat.TRANSLUCENT,
  ).apply { gravity = position }

  private fun round(color: Int, border: Int = Color.WHITE) = GradientDrawable().apply {
    shape = GradientDrawable.OVAL
    setColor(color)
    setStroke(dp(2), border)
  }

  private fun circleText(label: String, size: Float, background: GradientDrawable) = TextView(this).apply {
    text = label
    textSize = size
    typeface = Typeface.DEFAULT_BOLD
    setTextColor(Color.WHITE)
    gravity = Gravity.CENTER
    this.background = background
  }

  private fun screen(): Pair<Int, Int> =
    if (Build.VERSION.SDK_INT >= 30) windows.maximumWindowMetrics.bounds.let { it.width() to it.height() }
    else resources.displayMetrics.let { it.widthPixels to it.heightPixels }

  private fun showBubble() {
    val view = circleText("SOS", 16f, round(store.color)).apply {
      contentDescription = "Emergency SOS bubble. Tap to start a 3 second countdown."
      elevation = dp(6).toFloat()
      setOnClickListener { startCountdown() } // also used by screen readers
    }
    bubblePosition = overlayParams(dp(BUBBLE_DP), dp(BUBBLE_DP), Gravity.TOP or Gravity.START)
    placeAtSavedPosition()
    makeDraggable(view)
    windows.addView(view, bubblePosition)
    bubble = view
  }

  private fun placeAtSavedPosition() {
    val (width, height) = screen()
    bubblePosition.x = if (store.onLeftEdge) 0 else width - dp(BUBBLE_DP)
    bubblePosition.y = (store.heightShare * height).toInt().coerceIn(dp(32), maxOf(dp(32), height - dp(BUBBLE_DP + 80)))
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // The phone was rotated: keep the bubble on its edge.
    bubble?.let {
      placeAtSavedPosition()
      windows.updateViewLayout(it, bubblePosition)
    }
  }

  @SuppressLint("ClickableViewAccessibility") // performClick() is called for a tap
  private fun makeDraggable(view: View) {
    val slop = ViewConfiguration.get(this).scaledTouchSlop
    var startX = 0; var startY = 0
    var touchX = 0f; var touchY = 0f
    var dragging = false

    view.setOnTouchListener { v, event ->
      when (event.action) {
        MotionEvent.ACTION_DOWN -> {
          startX = bubblePosition.x; startY = bubblePosition.y
          touchX = event.rawX; touchY = event.rawY
          dragging = false
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - touchX
          val dy = event.rawY - touchY
          // A small finger wobble is still a tap, not a drag.
          if (!dragging && hypot(dx, dy) > slop) {
            dragging = true
            showCloseTarget()
          }
          if (dragging) {
            bubblePosition.x = startX + dx.toInt()
            bubblePosition.y = startY + dy.toInt()
            windows.updateViewLayout(v, bubblePosition)
            closeTarget?.alpha = if (isOverCloseTarget()) 1f else 0.7f
          }
        }
        MotionEvent.ACTION_UP -> {
          if (!dragging) v.performClick()
          else if (isOverCloseTarget()) turnOff()
          else snapToEdge()
          hideCloseTarget()
        }
        MotionEvent.ACTION_CANCEL -> {
          if (dragging) snapToEdge()
          hideCloseTarget()
        }
      }
      true
    }
  }

  private fun snapToEdge() {
    val (width, height) = screen()
    val size = dp(BUBBLE_DP)
    store.onLeftEdge = bubblePosition.x + size / 2 < width / 2
    store.heightShare = (bubblePosition.y.toFloat() / height).coerceIn(0f, 1f)
    val fromX = bubblePosition.x
    val fromY = bubblePosition.y
    placeAtSavedPosition()
    val toX = bubblePosition.x
    val toY = bubblePosition.y
    ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 180
      addUpdateListener {
        val view = bubble ?: return@addUpdateListener // turned off meanwhile
        val t = it.animatedValue as Float
        bubblePosition.x = (fromX + (toX - fromX) * t).toInt()
        bubblePosition.y = (fromY + (toY - fromY) * t).toInt()
        windows.updateViewLayout(view, bubblePosition)
      }
    }.start()
  }

  // ---------- "X" at the bottom ----------

  private fun showCloseTarget() {
    if (closeTarget != null) return
    val view = circleText("✕", 24f, round(0xCC222222.toInt())).apply { alpha = 0.7f }
    val params = overlayParams(dp(64), dp(64), Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
    params.y = dp(48)
    windows.addView(view, params)
    closeTarget = view
  }

  private fun hideCloseTarget() {
    remove(closeTarget)
    closeTarget = null
  }

  private fun isOverCloseTarget(): Boolean {
    val a = centre(bubble ?: return false)
    val b = centre(closeTarget ?: return false)
    return abs(a.first - b.first) < dp(56) && abs(a.second - b.second) < dp(56)
  }

  private fun centre(view: View): Pair<Int, Int> {
    val at = IntArray(2)
    view.getLocationOnScreen(at)
    return at[0] + view.width / 2 to at[1] + view.height / 2
  }

  // ---------- Countdown ----------

  private fun startCountdown() {
    if (countdown != null) return
    if (store.phones.isEmpty()) {
      // Nothing to send, so do not pretend with a countdown.
      SosNotifications.show(this, "SOS not sent", "Add trusted contacts in GuardianX")
      toast("Add trusted contacts in GuardianX")
      return
    }

    val title = showCard("CANCEL") { hideCountdown() }
    val card = countdown
    fun tick(left: Int) {
      if (countdown !== card) return // cancelled
      if (left == 0) {
        hideCountdown()
        sendSos("bubble")
      } else {
        title.text = "Sending SOS in $left"
        main.postDelayed({ tick(left - 1) }, 1000)
      }
    }
    tick(COUNTDOWN_SECONDS)
  }

  /** Second countdown, after the SMS: "Calling ... in 5 seconds". SosCallManager does the counting. */
  private fun showCallCountdown(call: CallCountdown?) {
    if (call == null) {
      if (callTitle != null) hideCountdown()
      return
    }
    val title = callTitle ?: runCatching { showCard("CANCEL CALL") { SosCallManager.cancel() } }.getOrNull()?.also { callTitle = it }
    title?.text = "${call.text} in ${call.secondsLeft} seconds"
  }

  /** Red card in the middle of the screen with one large button. Returns the text above the button. */
  private fun showCard(buttonText: String, onButton: () -> Unit): TextView {
    hideCountdown()
    val title = TextView(this).apply {
      textSize = 22f
      typeface = Typeface.DEFAULT_BOLD
      setTextColor(Color.WHITE)
      gravity = Gravity.CENTER
    }
    val button = Button(this).apply {
      text = buttonText
      textSize = 20f
      isAllCaps = true
      setTextColor(store.color)
      background = GradientDrawable().apply { setColor(Color.WHITE); cornerRadius = dp(14).toFloat() }
      setOnClickListener { onButton() }
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(24), dp(24), dp(24), dp(24))
      background = GradientDrawable().apply { setColor(store.color); cornerRadius = dp(20).toFloat() }
      addView(title)
      addView(button, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(72)).apply { topMargin = dp(20) })
    }
    windows.addView(card, overlayParams(dp(280), WindowManager.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    countdown = card
    return title
  }

  private fun hideCountdown() {
    remove(countdown)
    countdown = null
    callTitle = null
  }

  private fun remove(view: View?) {
    if (view != null) runCatching { windows.removeView(view) }
  }
}
