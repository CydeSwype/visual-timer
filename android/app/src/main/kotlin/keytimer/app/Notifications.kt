package keytimer.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.text.format.DateFormat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import keytimer.core.Phase
import keytimer.core.TimeFormat
import keytimer.core.TimerEngine
import keytimer.core.TimerState
import java.util.Date

/**
 * The live countdown and the "Time's up" alert.
 *
 * The countdown uses the system's own notification clock, so it stays right
 * with no service running. On Android 16 it asks to be a Live Update, which
 * adds a countdown chip to the status bar.
 */
object Notifications {
    const val COUNTDOWN_ID = 1
    const val TIME_UP_ID = 2
    private const val COUNTDOWN = "countdown"
    private const val TIME_UP = "time_up"

    fun createChannels(context: Context) {
        val countdown = NotificationChannel(
            COUNTDOWN,
            context.getString(R.string.channel_countdown),
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            description = context.getString(R.string.channel_countdown_about)
            setSound(null, null)
            setShowBadge(false)
        }
        // RingService plays the sound and vibrates, so the channel stays silent
        val timeUp = NotificationChannel(
            TIME_UP,
            context.getString(R.string.channel_time_up),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = context.getString(R.string.channel_time_up_about)
            setSound(null, null)
            enableVibration(false)
        }
        NotificationManagerCompat.from(context).createNotificationChannels(listOf(countdown, timeUp))
    }

    /** Shows the one notification that fits [state], and removes the other. */
    fun show(context: Context, state: TimerState) {
        val manager = NotificationManagerCompat.from(context)
        when (state.phase) {
            Phase.Idle -> {
                manager.cancel(COUNTDOWN_ID)
                manager.cancel(TIME_UP_ID)
            }
            Phase.Running, Phase.Paused -> {
                manager.cancel(TIME_UP_ID)
                post(context, COUNTDOWN_ID, countdown(context, state))
            }
            Phase.Done -> {
                manager.cancel(COUNTDOWN_ID)
                post(context, TIME_UP_ID, timeUp(context, state))
            }
        }
    }

    private fun post(context: Context, id: Int, notification: Notification) {
        val allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
        if (allowed) NotificationManagerCompat.from(context).notify(id, notification)
    }

    private fun countdown(context: Context, state: TimerState): Notification {
        val builder = base(context, COUNTDOWN)
            .setContentIntent(openApp(context))
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setOnlyAlertOnce(true)
            .setRequestPromotedOngoing(true)
        if (state.phase == Phase.Running) {
            val end = DateFormat.getTimeFormat(context).format(Date(state.deadlineMs))
            builder
                .setContentTitle(title(context, state))
                .setContentText(context.getString(R.string.notification_ends_at, end))
                .setShowWhen(true)
                .setWhen(state.deadlineMs)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .addAction(action(context, R.drawable.ic_pause, R.string.pause, ActionReceiver.TOGGLE))
        } else {
            val left = TimeFormat.clock(TimerEngine(state).snapshot(0).remainingSeconds)
            builder
                .setContentTitle(title(context, state))
                .setContentText(context.getString(R.string.notification_paused, left))
                .setShortCriticalText(left)
                .setShowWhen(false)
                .addAction(action(context, R.drawable.ic_play, R.string.resume, ActionReceiver.TOGGLE))
        }
        return builder
            .addAction(action(context, R.drawable.ic_timer, R.string.plus_one, ActionReceiver.PLUS_ONE))
            .addAction(action(context, R.drawable.ic_stop, R.string.stop, ActionReceiver.STOP))
            .build()
    }

    fun timeUp(context: Context, state: TimerState): Notification {
        val ring = PendingIntent.getActivity(
            context,
            1,
            Intent(context, RingActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return base(context, TIME_UP)
            .setContentTitle(context.getString(R.string.time_up))
            .setContentText(
                state.label.ifEmpty { context.getString(R.string.notification_done, length(state)) },
            )
            .setContentIntent(openApp(context))
            .setFullScreenIntent(ring, true)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOnlyAlertOnce(true)
            // Counts the overtime up
            .setShowWhen(true)
            .setWhen(state.deadlineMs)
            .setUsesChronometer(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(action(context, R.drawable.ic_stop, R.string.stop, ActionReceiver.STOP))
            .addAction(action(context, R.drawable.ic_timer, R.string.plus_one, ActionReceiver.PLUS_ONE))
            .build()
    }

    fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE,
    )

    private fun base(context: Context, channel: String) =
        NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_timer)
            .setColor(ContextCompat.getColor(context, R.color.accent))
            .setOngoing(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

    private fun action(context: Context, icon: Int, label: Int, action: String) =
        NotificationCompat.Action.Builder(
            icon,
            context.getString(label),
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, ActionReceiver::class.java)
                    .setAction(action)
                    .addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
                PendingIntent.FLAG_IMMUTABLE,
            ),
        ).build()

    private fun title(context: Context, state: TimerState) =
        state.label.ifEmpty { context.getString(R.string.notification_running, length(state)) }

    private fun length(state: TimerState) = TimeFormat.clock((state.totalMs / 1000).toInt())
}
