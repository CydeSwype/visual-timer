package keytimer.app

import android.animation.ValueAnimator
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.min
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import keytimer.core.Phase
import keytimer.core.TimeFormat
import keytimer.core.TimerEngine
import keytimer.core.TimerSnapshot
import keytimer.core.TimerState
import kotlinx.coroutines.delay

/** The running, paused or finished timer: a tint fills the screen as time passes. */
@Composable
fun TimerScreen(state: TimerState, timer: TimerController) {
    val calm = Calm.current()
    val snapshot = rememberSnapshot(state)
    val done = snapshot.phase == Phase.Done
    val paused = snapshot.phase == Phase.Paused

    Box(Modifier.fillMaxSize().background(calm.bg)) {
        Fill(calm, snapshot)
        BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding()) {
            val short = maxHeight < 420.dp
            val clockWidth = maxWidth
            val clockHeight = maxHeight * 0.5f
            val text = TimeFormat.clock(if (done) -snapshot.overtimeSeconds else snapshot.remainingSeconds)
            Status(
                calm,
                text = when {
                    done -> stringResource(R.string.time_up)
                    paused -> stringResource(R.string.paused)
                    else -> null
                },
                dot = done,
            )
            Column(
                Modifier.fillMaxSize().padding(bottom = if (short) 80.dp else 128.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Clock(text, clockWidth, clockHeight, if (paused) calm.muted else calm.ink)
                if (snapshot.label.isNotEmpty()) {
                    Text(
                        snapshot.label,
                        Modifier.padding(horizontal = 24.dp),
                        color = calm.ink,
                        fontFamily = Inter,
                        fontWeight = FontWeight.Medium,
                        fontSize = 28.sp,
                        textAlign = TextAlign.Center,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Row(
                Modifier
                    .align(Alignment.BottomCenter)
                    .padding(bottom = if (short) 12.dp else 40.dp),
                horizontalArrangement = Arrangement.spacedBy(14.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RoundButton(calm, R.drawable.ic_restart, stringResource(R.string.restart), onClick = timer::restart)
                if (done) {
                    RoundButton(calm, R.drawable.ic_stop, stringResource(R.string.stop), 80.dp, true, timer::stop)
                    PlusOne(calm, timer::addMinute)
                } else {
                    RoundButton(
                        calm,
                        if (paused) R.drawable.ic_play else R.drawable.ic_pause,
                        stringResource(if (paused) R.string.resume else R.string.pause),
                        80.dp,
                        true,
                        timer::toggle,
                    )
                    PlusOne(calm, timer::addMinute)
                    RoundButton(calm, R.drawable.ic_stop, stringResource(R.string.stop), onClick = timer::stop)
                }
            }
        }
    }
}

/** What to draw now, redrawn when a second passes or the fill moves by a visible step. */
@Composable
private fun rememberSnapshot(state: TimerState): TimerSnapshot {
    var now by remember(state) { mutableLongStateOf(System.currentTimeMillis()) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(state, lifecycle) {
        if (state.phase == Phase.Paused || state.phase == Phase.Idle) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = System.currentTimeMillis()
                val toNextSecond = Math.floorMod(state.deadlineMs - now, 1000L).let { if (it == 0L) 1000L else it }
                val step = if (now < state.deadlineMs) (state.totalMs / FILL_STEPS).coerceAtLeast(33) else 1000L
                delay(minOf(toNextSecond, step))
            }
        }
    }
    // A throwaway engine: the screen reads the timer but never changes it
    return TimerEngine(state).snapshot(now)
}

private const val FILL_STEPS = 800

/** The full-screen fill, and near the end its glow and the glow around the edges. */
@Composable
private fun Fill(calm: Calm, snapshot: TimerSnapshot) {
    val glow = if (snapshot.isGlowing) rememberGlow() else null
    Canvas(Modifier.fillMaxSize()) {
        val fraction = if (snapshot.phase == Phase.Done) 1f else snapshot.elapsedFraction
        val level = glow?.value ?: 0f
        drawRect(calm.fill(level), size = Size(size.width * fraction, size.height))
        if (glow != null) drawEdgeGlow(calm.accent.copy(alpha = 0.75f * (0.25f + 0.75f * level)))
    }
}

/** 0 to 1 and back every 2 seconds. With animations turned off it just stays on. */
@Composable
private fun rememberGlow(): State<Float> {
    if (!ValueAnimator.areAnimatorsEnabled()) return remember { mutableFloatStateOf(1f) }
    return rememberInfiniteTransition(label = "glow").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            tween(1000, easing = CubicBezierEasing(0.42f, 0f, 0.58f, 1f)),
            RepeatMode.Reverse,
        ),
        label = "glow",
    )
}

private fun DrawScope.drawEdgeGlow(color: Color) {
    val depth = maxOf(24.dp.toPx(), size.minDimension * 0.09f)
    val (w, h) = size
    val colors = listOf(color, color.copy(alpha = color.alpha * 0.3f), color.copy(alpha = 0f))
    drawRect(Brush.verticalGradient(colors, 0f, depth), size = Size(w, depth))
    drawRect(Brush.verticalGradient(colors, h, h - depth), Offset(0f, h - depth), Size(w, depth))
    drawRect(Brush.horizontalGradient(colors, 0f, depth), size = Size(depth, h))
    drawRect(Brush.horizontalGradient(colors, w, w - depth), Offset(w - depth, 0f), Size(depth, h))
}

/** Clock text as large as the space allows. Its size ignores the font-size setting, as it already fills the width. */
@Composable
fun Clock(text: String, width: Dp, height: Dp, color: Color) {
    // Inter's fixed-width digits are 0.63 em wide; colons and minus signs less
    val ems = text.sumOf { if (it.isDigit()) 0.64 else 0.45 }.toFloat()
    val size = min(width * 0.9f / ems, height)
    Text(
        text,
        color = color,
        maxLines = 1,
        softWrap = false,
        style = TextStyle(
            fontFamily = Inter,
            fontWeight = FontWeight.SemiBold,
            fontSize = with(LocalDensity.current) { size.toSp() },
            fontFeatureSettings = "tnum",
            letterSpacing = (-0.03).em,
        ),
    )
}

@Composable
private fun Status(calm: Calm, text: String?, dot: Boolean) {
    if (text == null) return
    Row(
        Modifier.padding(horizontal = 24.dp, vertical = 20.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (dot) Box(Modifier.size(10.dp).background(calm.accent, CircleShape))
        Text(
            text,
            color = if (dot) calm.ink else calm.muted,
            fontFamily = Inter,
            fontWeight = FontWeight.SemiBold,
            fontSize = 17.sp,
        )
    }
}

@Composable
private fun RoundButton(
    calm: Calm,
    icon: Int,
    label: String,
    size: Dp = 60.dp,
    primary: Boolean = false,
    onClick: () -> Unit,
) {
    Box(
        Modifier.circle(calm, size, primary).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painterResource(icon),
            contentDescription = label,
            Modifier.size(size * 0.42f),
            tint = if (primary) calm.onAccent else calm.ink,
        )
    }
}

@Composable
private fun PlusOne(calm: Calm, onClick: () -> Unit) {
    Box(
        Modifier
            .height(60.dp)
            .clip(CircleShape)
            .background(calm.surface)
            .border(1.dp, calm.line, CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 18.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            stringResource(R.string.plus_one),
            color = calm.ink,
            fontFamily = Inter,
            fontWeight = FontWeight.SemiBold,
            fontSize = 16.sp,
        )
    }
}

private fun Modifier.circle(calm: Calm, size: Dp, primary: Boolean) = this
    .size(size)
    .clip(CircleShape)
    .background(if (primary) calm.accent else calm.surface)
    .then(if (primary) Modifier else Modifier.border(1.dp, calm.line, CircleShape))
