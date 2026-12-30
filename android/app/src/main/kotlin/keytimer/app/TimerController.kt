package keytimer.app

import android.content.Context
import androidx.core.content.edit
import keytimer.core.Phase
import keytimer.core.TimerEngine
import keytimer.core.TimerState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * The one timer in the app. Every change goes through here, so the saved
 * state, the alarm and the notification always match what the screen shows.
 *
 * Nothing needs to run while a timer counts down: the deadline is saved, the
 * system holds the alarm, and the notification's clock ticks by itself.
 * Called on the main thread only.
 */
class TimerController(private val context: Context) {
    private val prefs = context.getSharedPreferences("timer", Context.MODE_PRIVATE)
    private val engine = TimerEngine(load())
    private val flow = MutableStateFlow(engine.state)

    val state: StateFlow<TimerState> = flow.asStateFlow()

    /** The last length started, offered again on the entry screen. */
    var lastMinutes: Int
        get() = prefs.getInt("lastMinutes", 25)
        private set(value) = prefs.edit { putInt("lastMinutes", value) }

    fun start(minutes: Double) {
        if (minutes <= 0) return
        change { start(minutes, it) }
        if (minutes >= 1) lastMinutes = minutes.toInt()
    }

    fun toggle() = change { toggle(it) }
    fun restart() = change { restart(it) }
    fun addMinute() = change { addMinutes(1, it) }
    fun stop() = change { clear() }

    /**
     * Sets the alarm and notification again after something dropped them: a
     * phone restart, an app update, or a force stop.
     */
    fun restore() = change { settle(it) }

    /**
     * The alarm went off. Returns true if the timer really is up; if it was
     * extended or stopped at the last moment, it only syncs the alarm.
     */
    fun onAlarm(): Boolean {
        change { settle(it) }
        return engine.state.phase == Phase.Done
    }

    private inline fun change(action: TimerEngine.(Long) -> Unit) {
        engine.action(System.currentTimeMillis())
        val state = engine.state
        save(state)
        if (state.phase == Phase.Running) {
            Alarms.schedule(context, state.deadlineMs)
        } else {
            Alarms.cancel(context)
        }
        Notifications.show(context, state)
        flow.value = state
    }

    private fun save(s: TimerState) = prefs.edit {
        putString("phase", s.phase.name)
        putLong("totalMs", s.totalMs)
        putLong("deadlineMs", s.deadlineMs)
        putLong("remainingMs", s.remainingMs)
        putString("label", s.label)
    }

    private fun load() = TimerState(
        phase = Phase.entries.find { it.name == prefs.getString("phase", null) } ?: Phase.Idle,
        totalMs = prefs.getLong("totalMs", 0),
        deadlineMs = prefs.getLong("deadlineMs", 0),
        remainingMs = prefs.getLong("remainingMs", 0),
        label = prefs.getString("label", null) ?: "",
    )
}
