// KeyTimer for Android.
//
// core: the timer, time entry and points rules in plain Kotlin, with no Android
// code, so they can be tested on any machine (and shared with an iPhone app
// later through Kotlin Multiplatform if that becomes a goal).
// app: the Android app, in Jetpack Compose, built on core.
pluginManagement {
    repositories {
        gradlePluginPortal()
        mavenCentral()
        google()
    }
}

dependencyResolutionManagement {
    repositories {
        mavenCentral()
        google()
    }
}

rootProject.name = "keytimer-android"
include(":core", ":app")
