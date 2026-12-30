package keytimer.core

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Where a timer is in its life. */
enum class Phase { Idle, Running, Paused, Done }

/**
 * Everything needed to bring a timer back after the app process is killed.
 * All times are wall-clock milliseconds, so a saved Running timer keeps
 * counting while the app is gone, as the Mac app's deadline does.
 */
data class TimerState(
    val phase: Phase = Phase.Idle,
    /** Length of the timer as set, in milliseconds. */
    val totalMs: Long = 0,
    /** When a Running timer reaches zero. */
    val deadlineMs: Long = 0,
    /** Time left on a Paused timer. */
    val remainingMs: Long = 0,
    /** Shown above the timer; set for timers started from the task list. */
    val label: String = "",
)

/** What the screen, notification and widget draw at one moment. */
data class TimerSnapshot(
    val phase: Phase,
    val totalSeconds: Int,
    /** Whole seconds left, rounded up, so 0 only shows once time is up. */
    val remainingSeconds: Int,
    /** Seconds since the timer reached zero (the overtime count-up). */
    val overtimeSeconds: Int,
    /** Share of the timer used up, 0 to 1: how far the Fill has grown. */
    val elapsedFraction: Float,
    /** The last-minute glow: on in the final stretch, and through overtime. */
    val isGlowing: Boolean,
    /** The final stretch only, before time is up. */
    val isLate: Boolean,
    val label: String,
)

/**
 * The KeyTimer countdown, ported from src/main.js.
 *
 * Rules kept from the Mac app and Chrome extension:
 * - A running timer counts to a wall-clock deadline, so it stays right even
 *   when the app sleeps.
 * - "Late" is the last minute, or the last quarter of a timer shorter than
 *   four minutes (LATE_SECONDS and LATE_FRACTION_SHORT).
 * - At zero the timer is Done and counts up as overtime; the glow stays on.
 * - Pausing a Done timer resets it to its full length.
 *
 * The engine holds no clock and no threads: every call takes `nowMs`, which
 * keeps it easy to test and safe to rebuild from a saved [TimerState].
 */
class TimerEngine(initial: TimerState = TimerState()) {

    var state: TimerState = initial
        private set

    /** Starts a new timer of [minutes] (fractions allowed), capped at 999. */
    fun start(minutes: Double, nowMs: Long, label: String = "") {
        val clamped = min(max(minutes, 0.0), TimeInput.MAX_MINUTES.toDouble())
        val totalMs = (clamped * 60_000).toLong()
        if (totalMs <= 0) return
        state = TimerState(
            phase = Phase.Running,
            totalMs = totalMs,
            deadlineMs = nowMs + totalMs,
            label = label,
        )
    }

    fun pause(nowMs: Long) {
        settle(nowMs)
        state = when (state.phase) {
            Phase.Running -> state.copy(
                phase = Phase.Paused,
                remainingMs = max(0, state.deadlineMs - nowMs),
            )
            // As on the Mac: pausing once time is up resets the timer
            Phase.Done -> state.copy(phase = Phase.Paused, remainingMs = state.totalMs)
            else -> state
        }
    }

    fun resume(nowMs: Long) {
        if (state.phase != Phase.Paused) return
        state = state.copy(phase = Phase.Running, deadlineMs = nowMs + state.remainingMs)
    }

    /** Space or P on the Mac: pause a running timer, resume a paused one. */
    fun toggle(nowMs: Long) {
        settle(nowMs)
        if (state.phase == Phase.Paused) resume(nowMs) else pause(nowMs)
    }

    /** R on the Mac: run the same timer again from its full length. */
    fun restart(nowMs: Long) {
        if (state.totalMs <= 0) return
        state = state.copy(phase = Phase.Running, deadlineMs = nowMs + state.totalMs, remainingMs = 0)
    }

    /**
     * Adds time, for the +1 min action in the notification. On a Done timer it
     * starts a fresh countdown of that length.
     */
    fun addMinutes(minutes: Int, nowMs: Long) {
        settle(nowMs)
        val extra = minutes * 60_000L
        state = when (state.phase) {
            Phase.Running -> state.copy(
                totalMs = state.totalMs + extra,
                deadlineMs = state.deadlineMs + extra,
            )
            Phase.Paused -> state.copy(
                totalMs = state.totalMs + extra,
                remainingMs = state.remainingMs + extra,
            )
            Phase.Done -> state.copy(phase = Phase.Running, totalMs = extra, deadlineMs = nowMs + extra)
            Phase.Idle -> state
        }
    }

    /** Stop: back to no timer at all. */
    fun clear() {
        state = TimerState()
    }

    /** Moves a Running timer to Done once its deadline has passed. */
    fun settle(nowMs: Long) {
        if (state.phase == Phase.Running && nowMs >= state.deadlineMs) {
            state = state.copy(phase = Phase.Done)
        }
    }

    fun snapshot(nowMs: Long): TimerSnapshot {
        settle(nowMs)
        val s = state
        val totalSeconds = (s.totalMs / 1000).toInt()
        val remainingMs = when (s.phase) {
            Phase.Running -> max(0, s.deadlineMs - nowMs)
            Phase.Paused -> s.remainingMs
            Phase.Done, Phase.Idle -> 0
        }
        val remainingSeconds = ceil(remainingMs / 1000.0).toInt()
        val overtimeSeconds =
            if (s.phase == Phase.Done) floor((nowMs - s.deadlineMs) / 1000.0).toInt().coerceAtLeast(0) else 0
        val elapsed = if (s.totalMs > 0) 1f - remainingMs.toFloat() / s.totalMs else 0f
        val late = isLate(s.phase, remainingSeconds, totalSeconds)
        return TimerSnapshot(
            phase = s.phase,
            totalSeconds = totalSeconds,
            remainingSeconds = remainingSeconds,
            overtimeSeconds = overtimeSeconds,
            elapsedFraction = elapsed.coerceIn(0f, 1f),
            isGlowing = late || s.phase == Phase.Done,
            isLate = late,
            label = s.label,
        )
    }

    companion object {
        const val LATE_SECONDS = 60
        const val LATE_FRACTION_SHORT = 0.25

        fun isLate(phase: Phase, remainingSeconds: Int, totalSeconds: Int): Boolean =
            phase != Phase.Done && phase != Phase.Idle &&
                remainingSeconds > 0 &&
                remainingSeconds <= min(LATE_SECONDS.toDouble(), totalSeconds * LATE_FRACTION_SHORT)
    }
}
