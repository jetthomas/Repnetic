package com.jetthomas.repnetic

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.VisibilityThreshold
import androidx.compose.animation.core.spring
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val openWidth = 88.dp

fun isFar(x: Float, width: Float) = x > width * 0.6f

// Where a row let go comes to rest: where the flick is going, not where it was let go. speed: a second
fun rest(x: Float, speed: Float, width: Float, open: Float): Float {
    val going = x + speed * 0.15f
    return if (isFar(going, width)) width else if (going > open / 2) open else 0f
}

// A row dragged towards its start shows Delete behind it. Let go part way and it stays open; far enough, or flicked,
// and it deletes. isOpen: it's the one row open. TalkBack gets Delete as an action of the row
@Composable
fun SwipeToDelete(isOpen: Boolean, onOpen: (Boolean) -> Unit, delete: () -> Unit, row: @Composable (Modifier) -> Unit) {
    val open = with(LocalDensity.current) { openWidth.toPx() }
    val x = remember { Animatable(0f) }
    var width by remember { mutableFloatStateOf(1f) }
    var pulled by remember { mutableFloatStateOf(0f) }
    var held by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val buzz = LocalHapticFeedback.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val now by rememberUpdatedState(delete)
    val label = stringResource(R.string.delete)
    LaunchedEffect(isOpen) { if (!isOpen && !held) x.animateTo(0f) }
    val far = held && isFar(x.value, width)
    LaunchedEffect(far) { if (far) buzz.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate) }
    Box(
        Modifier.fillMaxWidth().clipToBounds().onSizeChanged { width = it.width.toFloat() }.draggable(
            rememberDraggableState { by ->
                pulled -= by
                // Past its place it follows less and less
                scope.launch { x.snapTo(if (pulled < 0) pulled * width * 0.55f / (width - 0.55f * pulled) * 0.3f else pulled) }
            },
            Orientation.Horizontal,
            reverseDirection = rtl,
            onDragStarted = {
                pulled = x.value
                held = true
                onOpen(true)
            },
            onDragStopped = { speed ->
                held = false
                val to = rest(x.value, -speed, width, open)
                if (to != open) onOpen(false)
                if (to == width) now()
                x.animateTo(to, initialVelocity = -speed) // it goes on at the finger's speed
            },
        ),
    ) {
        if (x.value > 0) Box(Modifier.matchParentSize(), Alignment.CenterEnd) {
            Box(
                Modifier.width(with(LocalDensity.current) { max(open, x.value).toDp() }).fillMaxHeight().background(plateRed).clickable(onClick = delete).clearAndSetSemantics {},
                Alignment.Center,
            ) { Text(label, color = Color.White, maxLines = 1, style = archivo(15, 600)) }
        }
        Box(Modifier.offset { IntOffset(-x.value.roundToInt(), 0) }.background(colours.page)) {
            row(Modifier.semantics { customActions = listOf(CustomAccessibilityAction(label) { now().let { true } }) })
        }
    }
}

// Over the floating bar for a few seconds after a delete. text null: none
@Composable
fun UndoBar(text: String?, modifier: Modifier, done: () -> Unit, undo: () -> Unit) {
    var last by remember { mutableStateOf("") }
    LaunchedEffect(text) {
        last = text ?: return@LaunchedEffect
        delay(6000)
        done()
    }
    AnimatedVisibility(text != null, modifier, slideInVertically(spring(0.65f, 225f, IntOffset.VisibilityThreshold)) { it } + fadeIn(), slideOutVertically { it / 2 } + fadeOut()) {
        val shape = RoundedCornerShape(26.dp)
        Row(
            Modifier.padding(horizontal = 16.dp, vertical = 12.dp).widthIn(max = 640.dp).fillMaxWidth().shadow(12.dp, shape).background(colours.ink, shape)
                .heightIn(min = 52.dp).padding(start = 20.dp, end = 8.dp).semantics { liveRegion = LiveRegionMode.Polite },
            Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
        ) {
            Text(text ?: last, Modifier.weight(1f), colours.onInk, maxLines = 2, style = archivo(15))
            TextButton(undo, Modifier.heightIn(min = 48.dp)) { Text(stringResource(R.string.undo), color = colours.onInk, style = archivo(15, 700)) }
        }
    }
}
