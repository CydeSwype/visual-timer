package keytimer.core

import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Typed time entry, ported from parse_timer_input and describe_timer_input in
 * src/main.js: minutes ("25"), hours and minutes with a colon ("1:30") or
 * with an h ("3h23"). Totals are capped at 999 minutes.
 */
object TimeInput {
    const val MAX_MINUTES = 999

    fun parseMinutes(text: String): Double {
        val t = text.trim().lowercase()
        val sep = when {
            ':' in t -> ':'
            'h' in t -> 'h'
            else -> null
        }
        val minutes = if (sep != null) {
            val parts = t.split(sep)
            val hours = leadingNumber(parts[0])
            val mins = leadingNumber(parts.getOrElse(1) { "" }.replace("m", ""))
            hours * 60 + mins
        } else {
            leadingNumber(t)
        }
        return min(minutes, MAX_MINUTES.toDouble())
    }

    /** The hint shown while typing: "25 mins" or "1:30 = 1h 30m". */
    fun describe(text: String): String {
        val total = parseMinutes(text)
        if (!Regex("[:h]", RegexOption.IGNORE_CASE).containsMatchIn(text)) return "$text mins"
        val h = floor(total / 60).toInt()
        val m = (total - h * 60).roundToInt()
        return "$text = ${h}h ${m}m"
    }

    // Like JavaScript's parseFloat: reads the number at the start, 0 if none
    private fun leadingNumber(s: String): Double =
        Regex("^\\s*[-+]?(\\d+\\.?\\d*|\\.\\d+)").find(s)?.value?.trim()?.toDoubleOrNull() ?: 0.0
}

/** Clock text, ported from format_time: "05:00", "125:00", "-00:42". */
object TimeFormat {
    fun clock(seconds: Int): String {
        val sign = if (seconds < 0) "-" else ""
        val a = abs(seconds)
        val minutes = a / 60
        val secs = a % 60
        val mm = if (minutes > 99) minutes.toString().padStart(3, '0') else minutes.toString().padStart(2, '0')
        return sign + mm + ":" + secs.toString().padStart(2, '0')
    }
}
