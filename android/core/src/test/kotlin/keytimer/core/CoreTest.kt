package keytimer.core

import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TimerEngineTest {
    private val t0 = 1_000_000L

    @Test
    fun countsDownToTheDeadline() {
        val e = TimerEngine()
        e.start(25.0, t0)
        assertEquals(1500, e.snapshot(t0).remainingSeconds)
        assertEquals(1499, e.snapshot(t0 + 1_000).remainingSeconds)
        // Partial seconds round up, so the clock never shows 00:00 early
        assertEquals(1500, e.snapshot(t0 + 1).remainingSeconds)
        assertEquals(0.5f, e.snapshot(t0 + 750_000).elapsedFraction, 0.0001f)
    }

    @Test
    fun goesDoneAndCountsOvertime() {
        val e = TimerEngine()
        e.start(1.0, t0)
        val done = e.snapshot(t0 + 60_000)
        assertEquals(Phase.Done, done.phase)
        assertEquals(0, done.overtimeSeconds)
        assertEquals(42, e.snapshot(t0 + 102_000).overtimeSeconds)
        assertTrue(e.snapshot(t0 + 102_000).isGlowing)
        assertEquals(1f, done.elapsedFraction)
    }

    @Test
    fun lateIsTheLastMinuteOrLastQuarter() {
        val e = TimerEngine()
        e.start(25.0, t0)
        assertFalse(e.snapshot(t0 + (1500 - 61) * 1000L).isLate)
        assertTrue(e.snapshot(t0 + (1500 - 60) * 1000L).isLate)
        // A 2-minute timer glows for its last 30 seconds
        e.start(2.0, t0)
        assertFalse(e.snapshot(t0 + 89_000).isLate)
        assertTrue(e.snapshot(t0 + 90_000).isLate)
        assertTrue(e.snapshot(t0 + 90_000).isGlowing)
    }

    @Test
    fun pauseKeepsTimeLeftAndResumeContinues() {
        val e = TimerEngine()
        e.start(10.0, t0)
        e.pause(t0 + 60_000)
        assertEquals(540, e.snapshot(t0 + 500_000).remainingSeconds)
        e.resume(t0 + 500_000)
        assertEquals(530, e.snapshot(t0 + 510_000).remainingSeconds)
    }

    @Test
    fun pausingADoneTimerResetsIt() {
        val e = TimerEngine()
        e.start(1.0, t0)
        e.toggle(t0 + 90_000)
        val s = e.snapshot(t0 + 90_000)
        assertEquals(Phase.Paused, s.phase)
        assertEquals(60, s.remainingSeconds)
    }

    @Test
    fun restartAndAddMinute() {
        val e = TimerEngine()
        e.start(5.0, t0)
        e.restart(t0 + 120_000)
        assertEquals(300, e.snapshot(t0 + 120_000).remainingSeconds)
        e.addMinutes(1, t0 + 120_000)
        assertEquals(360, e.snapshot(t0 + 120_000).remainingSeconds)
        // +1 min on a finished timer starts a one-minute countdown
        e.addMinutes(1, t0 + 1_000_000)
        val s = e.snapshot(t0 + 1_000_000)
        assertEquals(Phase.Running, s.phase)
        assertEquals(60, s.remainingSeconds)
    }

    @Test
    fun savedStateKeepsCountingWhileAppIsGone() {
        val e = TimerEngine()
        e.start(25.0, t0, label = "Write report")
        val restored = TimerEngine(e.state)
        val s = restored.snapshot(t0 + 600_000)
        assertEquals(900, s.remainingSeconds)
        assertEquals("Write report", s.label)
    }

    @Test
    fun capsAt999Minutes() {
        val e = TimerEngine()
        e.start(5000.0, t0)
        assertEquals(999 * 60, e.snapshot(t0).totalSeconds)
    }
}

class TimeInputTest {
    @Test
    fun parsesTheSameFormsAsTheMacApp() {
        assertEquals(25.0, TimeInput.parseMinutes("25"))
        assertEquals(90.0, TimeInput.parseMinutes("1:30"))
        assertEquals(203.0, TimeInput.parseMinutes("3h23"))
        assertEquals(180.0, TimeInput.parseMinutes("3h"))
        assertEquals(203.0, TimeInput.parseMinutes("3H23m"))
        assertEquals(999.0, TimeInput.parseMinutes("2000"))
        assertEquals(0.0, TimeInput.parseMinutes("abc"))
    }

    @Test
    fun describesWhatWasTyped() {
        assertEquals("25 mins", TimeInput.describe("25"))
        assertEquals("1:30 = 1h 30m", TimeInput.describe("1:30"))
        assertEquals("3h23 = 3h 23m", TimeInput.describe("3h23"))
    }

    @Test
    fun formatsTheClock() {
        assertEquals("25:00", TimeFormat.clock(1500))
        assertEquals("05:07", TimeFormat.clock(307))
        assertEquals("125:00", TimeFormat.clock(7500))
        assertEquals("-00:42", TimeFormat.clock(-42))
    }
}

class PointsLedgerTest {
    private val today = LocalDate.of(2026, 12, 30)

    @Test
    fun onePointPerRunningMinuteWithCarryOver() {
        val p = PointsLedger()
        assertEquals(0, p.addRunningTime(40_000, today))
        assertEquals(1, p.addRunningTime(20_000, today))
        assertEquals(25, p.addRunningTime(25 * 60_000L, today))
        assertEquals(26, p.pointsOn(today))
    }

    @Test
    fun streakCountsBackFromTodayOrYesterday() {
        val days = mapOf(
            today.minusDays(1) to 120,
            today.minusDays(2) to 100,
            today.minusDays(3) to 40,
            today.minusDays(4) to 300,
        )
        // Today not met yet: the streak still shows the last two days
        assertEquals(2, PointsLedger(days + (today to 10)).streak(today))
        assertEquals(3, PointsLedger(days + (today to 100)).streak(today))
        assertEquals(0, PointsLedger(mapOf(today.minusDays(2) to 500)).streak(today))
        assertEquals(1, PointsLedger(days + (today to 30), dailyGoal = 110).streak(today))
    }
}
