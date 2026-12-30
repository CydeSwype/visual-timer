package keytimer.app

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import keytimer.core.Phase
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    // Once allowed, show the countdown for the timer that is already running
    private val askForNotifications =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
            if (allowed) timer.restore()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) timer.restore()
        setContent {
            val state by timer.state.collectAsStateWithLifecycle()
            if (state.phase == Phase.Idle) {
                EntryScreen(lastMinutes = timer.lastMinutes, onStart = ::start)
            } else {
                TimerScreen(state, timer)
            }
        }
    }

    private fun start(minutes: Double) {
        timer.start(minutes)
        // Asked at the first timer, when it's clear what it is for. Android
        // stops showing the question after two refusals.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            askForNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
}

/** The timer screen over the lock screen, while time is up. */
class RingActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O_MR1) {
            // Android 8.0 doesn't read showWhenLocked and turnScreenOn from the manifest
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON,
            )
        }
        enableEdgeToEdge()
        setContent {
            val state by timer.state.collectAsStateWithLifecycle()
            if (state.phase == Phase.Done) TimerScreen(state, timer)
        }
        // Stop, +1 min and Restart, here or in the notification, all end the ring
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                timer.state.first { it.phase != Phase.Done }
                finish()
            }
        }
    }
}
