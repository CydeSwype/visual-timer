package keytimer.app

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight

/** The Calm design's colors, copied from src/styles.css. */
class Calm(
    val bg: Color,
    val surface: Color,
    val ink: Color,
    val muted: Color,
    val line: Color,
    val chip: Color,
    /** How much accent is mixed into the fill, at rest and at the glow's peak. */
    val tint: Float,
    val tintStrong: Float,
) {
    val accent = Color(0xFF2F7D6D)
    val onAccent = Color.White

    fun fill(glow: Float): Color = mix(bg, accent, tint + (tintStrong - tint) * glow)

    companion object {
        val light = Calm(
            bg = Color(0xFFF8F6F2),
            surface = Color(0xFFFFFFFF),
            ink = Color(0xFF1E1C19),
            muted = Color(0xFF615C54),
            line = Color(0xFFE2DDD3),
            chip = Color(0xFFEFEBE4),
            tint = 0.26f,
            tintStrong = 0.50f,
        )
        val dark = Calm(
            bg = Color(0xFF181716),
            surface = Color(0xFF201F1D),
            ink = Color(0xFFF3F0EA),
            muted = Color(0xFFA7A096),
            line = Color(0xFF34312D),
            chip = Color(0xFF2A2825),
            tint = 0.34f,
            tintStrong = 0.58f,
        )

        @Composable
        fun current(): Calm = if (isSystemInDarkTheme()) dark else light

        // Like CSS color-mix(in srgb). Compose's own lerp mixes in another color space.
        private fun mix(a: Color, b: Color, t: Float) = Color(
            red = a.red + (b.red - a.red) * t,
            green = a.green + (b.green - a.green) * t,
            blue = a.blue + (b.blue - a.blue) * t,
        )
    }
}

@OptIn(ExperimentalTextApi::class)
private fun inter(weight: FontWeight) = Font(
    R.font.inter,
    weight,
    variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight)),
)

val Inter = FontFamily(inter(FontWeight.Normal), inter(FontWeight.Medium), inter(FontWeight.SemiBold))
