package expo.modules.floatingsos

import android.content.Context
import android.content.pm.ApplicationInfo
import org.json.JSONArray
import org.json.JSONObject

/**
 * Everything the bubble must know when JavaScript is NOT running: the settings, the trusted
 * contacts, and SOS records waiting to be uploaded. Kept in private SharedPreferences.
 */
class FloatingSosStore(private val context: Context) {
  private val prefs = context.applicationContext.getSharedPreferences("floating_sos", Context.MODE_PRIVATE)

  // ---- Settings ----
  /** The user's switch. The bubble can also run just for navigation while this is false. */
  var enabled: Boolean
    get() = prefs.getBoolean("enabled", false)
    set(value) = prefs.edit().putBoolean("enabled", value).apply()

  var autoStartNavigation: Boolean
    get() = prefs.getBoolean("autoStartNavigation", false)
    set(value) = prefs.edit().putBoolean("autoStartNavigation", value).apply()

  /** The app theme's red, sent by JavaScript. */
  var color: Int
    get() = prefs.getInt("color", 0xFFDA4848.toInt())
    set(value) = prefs.edit().putInt("color", value).apply()

  // ---- Bubble position: which edge, and how far down as a share of the screen (survives rotation) ----
  var onLeftEdge: Boolean
    get() = prefs.getBoolean("left", false)
    set(value) = prefs.edit().putBoolean("left", value).apply()

  var heightShare: Float
    get() = prefs.getFloat("y", 0.4f)
    set(value) = prefs.edit().putFloat("y", value).apply()

  // ---- Trusted contacts (phone numbers only) ----
  val userId: String get() = prefs.getString("userId", "") ?: ""

  val phones: List<String>
    get() = JSONArray(prefs.getString("phones", "[]")).let { a -> List(a.length()) { a.getString(it) } }

  /** Name of the first (primary) contact, shown in "Calling ...". */
  val primaryName: String get() = prefs.getString("primaryName", "") ?: ""

  /** userId is null when only the contacts changed. */
  fun saveContacts(phones: List<String>, primaryName: String, userId: String?) {
    val clean = phones.map { p -> p.filter { it.isDigit() || it == '+' } }.filter { it.isNotEmpty() }.distinct()
    val edit = prefs.edit().putString("phones", JSONArray(clean).toString()).putString("primaryName", primaryName)
    if (userId != null) edit.putString("userId", userId)
    edit.apply()
  }

  /** Logout: nobody's contacts stay on the phone and the bubble is switched off. */
  fun clearUser() =
    prefs.edit().remove("phones").remove("primaryName").remove("userId").putBoolean("enabled", false).apply()

  // ---- Call after SOS ----
  var callTarget: String
    get() = prefs.getString("callTarget", "contact") ?: "contact"
    set(value) = prefs.edit().putString("callTarget", value).apply()

  /** ON by default in development (debuggable) builds, OFF in normal builds, until the user changes it. */
  var testMode: Boolean
    get() = prefs.getBoolean("testMode", context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
    set(value) = prefs.edit().putBoolean("testMode", value).commit().let {}

  var testNumber: String
    get() = prefs.getString("testNumber", "") ?: ""
    set(value) = prefs.edit().putString("testNumber", value).apply()

  /** Police stations: the newest list from the server, or the copy that came with the app. */
  var stations: List<JSONObject>
    get() = runCatching { toList(prefs.getString("stations", null) ?: error("not synced yet")) }.getOrElse {
      runCatching {
        val file = context.assets.open("police_stations.json").bufferedReader().use { it.readText() }
        toList(JSONObject(file).getJSONArray("stations").toString())
      }.getOrDefault(emptyList())
    }
    set(value) = prefs.edit().putString("stations", JSONArray(value).toString()).apply()

  private fun toList(json: String) = JSONArray(json).let { a -> List(a.length()) { a.getJSONObject(it) } }

  /** The last 50 call attempts, newest last. */
  fun callLog(): List<JSONObject> = synchronized(LOCK) { toList(prefs.getString("callLog", "[]") ?: "[]") }

  fun addCallLog(entry: JSONObject) = synchronized(LOCK) { writeCallLog((callLog() + entry).takeLast(50)) }

  fun markCallUploaded(id: String) = synchronized(LOCK) {
    writeCallLog(callLog().onEach { if (it.getString("id") == id) it.put("uploaded", true) })
  }

  private fun writeCallLog(list: List<JSONObject>) {
    prefs.edit().putString("callLog", JSONArray(list).toString()).commit()
  }

  // ---- SOS records not yet uploaded to the server ----
  fun pending(): List<JSONObject> = synchronized(LOCK) {
    JSONArray(prefs.getString("pending", "[]")).let { a -> List(a.length()) { a.getJSONObject(it) } }
  }

  // commit(), not apply(): the record must be on disk even if Android kills the app right after.
  fun addPending(record: JSONObject) = synchronized(LOCK) {
    writePending((pending() + record).takeLast(20))
  }

  fun removePending(id: String) = synchronized(LOCK) {
    writePending(pending().filter { it.getString("id") != id })
  }

  private fun writePending(list: List<JSONObject>) {
    prefs.edit().putString("pending", JSONArray(list).toString()).commit()
  }

  private companion object {
    val LOCK = Any()
  }
}
