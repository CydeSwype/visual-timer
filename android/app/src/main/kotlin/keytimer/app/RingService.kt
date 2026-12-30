package keytimer.app

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.ServiceCompat
import androidx.core.content.getSystemService
import keytimer.core.Phase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/**
 * Rings when time is up: the KeyTimer ding and a short buzz every 5 seconds
 * for a minute (the Mac app's repeating alarm), or until the timer is stopped
 * or extended. It plays at the phone's alarm volume. The notification stays
 * afterwards and keeps counting the overtime.
 */
class RingService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var ringing: Job? = null
    private var player: MediaPlayer? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Always go to the foreground first: Android requires it after
        // startForegroundService, even if the timer was stopped just now
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED
        } else {
            0
        }
        ServiceCompat.startForeground(
            this,
            Notifications.TIME_UP_ID,
            Notifications.timeUp(this, timer.state.value),
            type,
        )

        ringing?.cancel()
        ringing = scope.launch {
            val sound = launch {
                repeat(RINGS) {
                    ring()
                    delay(RING_EVERY_MS)
                }
                finish(keepNotification = true)
            }
            timer.state.first { it.phase != Phase.Done }
            sound.cancel()
            finish(keepNotification = false)
        }
        return START_NOT_STICKY
    }

    private fun finish(keepNotification: Boolean) {
        ServiceCompat.stopForeground(
            this,
            if (keepNotification) ServiceCompat.STOP_FOREGROUND_DETACH else ServiceCompat.STOP_FOREGROUND_REMOVE,
        )
        stopSelf()
    }

    private fun ring() {
        val attributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        player?.release()
        player = MediaPlayer.create(this, R.raw.ding, attributes, AudioManager.AUDIO_SESSION_ID_GENERATE)
            ?.apply { start() }

        @Suppress("DEPRECATION") // The replacement needs Android 13
        getSystemService<Vibrator>()?.vibrate(
            VibrationEffect.createWaveform(longArrayOf(0, 400, 200, 400), -1),
            attributes,
        )
    }

    override fun onDestroy() {
        scope.cancel()
        player?.release()
        player = null
        getSystemService<Vibrator>()?.cancel()
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        super.onDestroy()
    }

    companion object {
        private const val RING_EVERY_MS = 5_000L
        private const val RINGS = 13 // at 0, 5, ... 60 seconds

        private var wakeLock: PowerManager.WakeLock? = null

        /** Keeps the processor on from the alarm until the ringing is over. */
        fun holdAwake(context: Context) {
            wakeLock?.let { if (it.isHeld) it.release() }
            wakeLock = context.getSystemService<PowerManager>()
                ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KeyTimer:ring")
                ?.apply { acquire((RINGS + 1) * RING_EVERY_MS) }
        }
    }
}
