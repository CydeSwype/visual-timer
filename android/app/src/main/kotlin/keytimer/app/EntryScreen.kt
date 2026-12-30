package keytimer.app

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import keytimer.core.TimeInput

private val QUICK_PICKS = listOf(5, 10, 15, 25, 45)
private const val MAX_TYPED = 6

/**
 * Sets a timer: one tap on a common length, or typed on the number pad as on
 * the Mac ("25", or "1:30" for hours and minutes). With nothing typed, Start
 * runs the last length again.
 */
@Composable
fun EntryScreen(lastMinutes: Int, onStart: (Double) -> Unit) {
    val calm = Calm.current()
    var typed by rememberSaveable { mutableStateOf("") }
    val shown = typed.ifEmpty { lastMinutes.toString() }
    val minutes = TimeInput.parseMinutes(shown)

    fun press(key: Char) {
        val allowed = typed.length < MAX_TYPED && (key != ':' || (typed.isNotEmpty() && ':' !in typed))
        if (allowed) typed += key
    }

    val display = @Composable { modifier: Modifier ->
        Column(modifier, Arrangement.Center, Alignment.CenterHorizontally) {
            BoxWithConstraints(contentAlignment = Alignment.Center) {
                Clock(shown, maxWidth, 112.dp, if (typed.isEmpty()) calm.muted else calm.ink)
            }
            Text(
                TimeInput.describe(shown),
                color = calm.muted,
                fontFamily = Inter,
                fontWeight = FontWeight.Medium,
                fontSize = 18.sp,
            )
        }
    }
    val controls = @Composable { modifier: Modifier, keyHeight: Int ->
        Column(modifier, Arrangement.spacedBy(8.dp, Alignment.Bottom)) {
            Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                QUICK_PICKS.forEach { pick ->
                    Key(Modifier.weight(1f).height(44.dp), { onStart(pick.toDouble()) }, calm.chip) {
                        Label(pick.toString(), 16, calm)
                    }
                }
            }
            listOf("123", "456", "789", ":0<").forEach { row ->
                Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(8.dp)) {
                    row.forEach { key ->
                        val onClick = { if (key == '<') typed = typed.dropLast(1) else press(key) }
                        Key(Modifier.weight(1f).height(keyHeight.dp), onClick) {
                            if (key == '<') {
                                Icon(
                                    painterResource(R.drawable.ic_backspace),
                                    stringResource(R.string.delete),
                                    Modifier.size(26.dp),
                                    tint = calm.ink,
                                )
                            } else {
                                Label(key.toString(), 28, calm)
                            }
                        }
                    }
                }
            }
            val ready = minutes > 0
            Key(
                Modifier.fillMaxWidth().height((keyHeight - 4).dp).alpha(if (ready) 1f else 0.4f),
                { onStart(minutes) },
                calm.accent,
                enabled = ready,
            ) {
                Text(
                    stringResource(R.string.start),
                    color = calm.onAccent,
                    fontFamily = Inter,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 20.sp,
                )
            }
        }
    }

    BoxWithConstraints(
        Modifier.fillMaxSize().background(calm.bg).safeDrawingPadding().padding(16.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (maxWidth > maxHeight) {
            // Landscape: the time on the left, the pad on the right
            val key = ((maxHeight.value - 84) / 5).toInt().coerceIn(36, 72)
            Row(Modifier.fillMaxSize(), Arrangement.spacedBy(24.dp), Alignment.CenterVertically) {
                display(Modifier.weight(1f).fillMaxHeight())
                controls(Modifier.weight(1f).widthIn(max = 480.dp), key)
            }
        } else {
            val key = ((maxHeight.value - 84 - 170) / 5).toInt().coerceIn(40, 72)
            Column(Modifier.widthIn(max = 480.dp).fillMaxHeight()) {
                display(Modifier.weight(1f).fillMaxWidth())
                controls(Modifier.fillMaxWidth(), key)
            }
        }
    }
}

@Composable
private fun Key(
    modifier: Modifier,
    onClick: () -> Unit,
    color: Color = Color.Transparent,
    enabled: Boolean = true,
    content: @Composable () -> Unit,
) {
    Box(
        modifier
            .clip(CircleShape)
            .background(color)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { content() }
}

@Composable
private fun Label(text: String, size: Int, calm: Calm) = Text(
    text,
    color = calm.ink,
    fontFamily = Inter,
    fontWeight = FontWeight.Medium,
    fontSize = size.sp,
)
