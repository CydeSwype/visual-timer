package keytimer.app

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import androidx.core.content.ContextCompat
import androidx.core.content.getSystemService

/** The system alarm that ends a timer, even with the phone asleep or the app closed. */
object Alarms {
    fun schedule(context: Context, atMs: Long) {
        val manager = context.getSystemService<AlarmManager>() ?: return
        val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()
        if (exact) {
            // An alarm-clock alarm is the one kind that battery saving never delays
            manager.setAlarmClock(
                AlarmManager.AlarmClockInfo(atMs, Notifications.openApp(context)),
                intent(context),
            )
        } else {
            // Android 12 lets people turn exact alarms off; this one can be late
            manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, intent(context))
        }
    }

    fun cancel(context: Context) {
        context.getSystemService<AlarmManager>()?.cancel(intent(context))
    }

    private fun intent(context: Context) = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, AlarmReceiver::class.java).addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
}

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!context.timer.onAlarm()) return
        RingService.holdAwake(context)
        try {
            ContextCompat.startForegroundService(context, Intent(context, RingService::class.java))
        } catch (e: IllegalStateException) {
            // Only possible after a non-exact alarm. The notification is already up.
            Log.w("KeyTimer", "Could not start ringing", e)
        }
    }
}

/** The buttons in the notifications. */
class ActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            TOGGLE -> context.timer.toggle()
            PLUS_ONE -> context.timer.addMinute()
            STOP -> context.timer.stop()
        }
    }

    companion object {
        const val TOGGLE = "keytimer.TOGGLE"
        const val PLUS_ONE = "keytimer.PLUS_ONE"
        const val STOP = "keytimer.STOP"
    }
}

/** Brings the timer back after a phone restart, app update or clock change. */
class RestoreReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            -> context.timer.restore()
        }
    }
}
