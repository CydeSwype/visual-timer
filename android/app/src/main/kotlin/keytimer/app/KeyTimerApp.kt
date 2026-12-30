package keytimer.app

import android.app.Application
import android.content.Context

class KeyTimerApp : Application() {
    val timer by lazy { TimerController(this) }

    override fun onCreate() {
        super.onCreate()
        Notifications.createChannels(this)
    }
}

val Context.timer: TimerController get() = (applicationContext as KeyTimerApp).timer
