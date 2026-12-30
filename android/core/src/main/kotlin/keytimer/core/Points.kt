package keytimer.core

import java.time.LocalDate

/**
 * Points and streaks, ported from the gamification code in src/main.js.
 *
 * - One point for every full minute a task-list timer runs. Time left over
 *   from a pause carries into the next run, so 40 s + 20 s earns a point.
 * - Points count toward the local calendar day they were earned on.
 * - A streak is the run of days, back from today, that met the daily goal
 *   (default 100). If today hasn't met it yet, the count starts at yesterday,
 *   so a streak isn't lost in the morning. At most 365 days are counted.
 */
class PointsLedger(
    dailyPoints: Map<LocalDate, Int> = emptyMap(),
    var dailyGoal: Int = DEFAULT_GOAL,
    /** Running time not yet worth a whole point. */
    carryMs: Long = 0,
) {
    private val daily = dailyPoints.toMutableMap()

    var carryMs: Long = carryMs
        private set

    val dailyPoints: Map<LocalDate, Int> get() = daily

    fun pointsOn(date: LocalDate): Int = daily[date] ?: 0

    /**
     * Records [ms] of task-timer running time that ended on [date], and
     * returns how many points it earned.
     */
    fun addRunningTime(ms: Long, date: LocalDate): Int {
        if (ms <= 0) return 0
        val total = carryMs + ms
        val earned = (total / MS_PER_POINT).toInt()
        carryMs = total % MS_PER_POINT
        if (earned > 0) daily[date] = pointsOn(date) + earned
        return earned
    }

    fun streak(today: LocalDate): Int {
        var day = if (pointsOn(today) < dailyGoal) today.minusDays(1) else today
        var count = 0
        repeat(MAX_STREAK_DAYS) {
            if (pointsOn(day) >= dailyGoal) {
                count++
                day = day.minusDays(1)
            } else {
                return count
            }
        }
        return count
    }

    companion object {
        const val DEFAULT_GOAL = 100
        const val MS_PER_POINT = 60_000L
        const val MAX_STREAK_DAYS = 365
    }
}
