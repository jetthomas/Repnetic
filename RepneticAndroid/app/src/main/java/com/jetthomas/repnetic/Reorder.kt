package com.jetthomas.repnetic

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.zIndex
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

// Dragging a row to its place, as on the website (useReorder.js): held, the rows close up to their names around the
// finger and the others part where it will land. The list keeps its height, with space above the rows, so the held
// name stays where it was
// shortcut: the page doesn't scroll by itself at the edges, so a list longer than the screen takes two drags; add
// it if lists over some 14 exercises turn up

private val closedRow = 48.dp

// row: a row closed up to its name, in pixels
class Reorder(private val row: Float) {
    data class Held(
        val first: Int, val count: Int, // the rows in the hand: one, or a superset
        val pad: Float, val height: Int, val grab: Float,
        val y: Float, // where the first of them is, from the top of the closed-up rows
        val at: Int, val above: Int, // where they'd land
    )

    var held by mutableStateOf<Held?>(null)
    var height = 0
    var place: LayoutCoordinates? = null // the list's

    fun holds(i: Int) = held?.let { i in it.first until it.first + it.count } == true

    fun offset(i: Int): Float {
        val now = held ?: return 0f
        if (holds(i)) return now.y - now.first * row
        val place = if (i < now.first) i else i - now.count // without the held ones
        return ((if (place < now.above) place else place + now.count) - i) * row
    }

    // middle: the handle's. start and y: the finger's, all from the top of the list
    fun take(list: List<Linkable<*>>, i: Int, middle: Float, start: Float) {
        val mine = list.groups.first { i in it }
        val pad = max(0f, middle - (i + 0.5f) * row)
        val top = mine.first * row
        held = Held(mine.first, mine.count(), pad, height, start - pad - top, top, list.groups.indexOf(mine), mine.first)
    }

    fun drag(list: List<Linkable<*>>, y: Float) {
        val now = held ?: return
        val want = y - now.grab - now.pad
        val inside = want.coerceIn(0f, (list.size - now.count) * row)
        val over = want - inside
        val to = inside + over * row * 0.55f / (row + 0.55f * abs(over)) // past the ends it follows less and less
        val (at, above) = landing((to / row).toDouble(), list.groups.filter { it.first != now.first }.map { it.count() })
        held = now.copy(y = to, at = at, above = above)
    }
}

@Composable
fun rememberReorder(): Reorder {
    val row = with(LocalDensity.current) { closedRow.toPx() }
    return remember(row) { Reorder(row) }
}

// The rows a handle moves among. carded: on a card of their own while closed up
@Composable
fun ReorderList(reorder: Reorder, keys: List<String>, spacing: Dp = 0.dp, carded: Boolean = false, rows: @Composable () -> Unit) {
    val held = reorder.held
    val density = LocalDensity.current
    val (card, edge) = colours.card to colours.cardEdge
    // One added or gone under the finger, on another device: nothing moves
    LaunchedEffect(keys.toSet()) { reorder.held = null }
    Column(
        Modifier.onGloballyPositioned {
            reorder.place = it
            if (reorder.held == null) reorder.height = it.size.height
        }.then(if (held == null) Modifier else with(density) {
            Modifier.height(held.height.toDp()).padding(top = held.pad.toDp()).then(if (!carded) Modifier else Modifier.drawBehind {
                val (over, round) = 8.dp.toPx() to CornerRadius(16.dp.toPx())
                val box = Size(size.width, keys.size * closedRow.toPx() + 2 * over)
                drawRoundRect(card, Offset(0f, -over), box, round)
                drawRoundRect(edge, Offset(0f, -over), box, round, Stroke(1.dp.toPx()))
            })
        }),
        Arrangement.spacedBy(if (held == null) spacing else 0.dp),
    ) { rows() }
}

// What a row is while one is dragged. tied: moves with the others of its superset
@Composable
fun ClosedRow(name: String, tied: Boolean, modifier: Modifier = Modifier) = Row(
    modifier.height(closedRow), Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
) {
    Text(name, Modifier.weight(1f), colours.ink, maxLines = 1, overflow = TextOverflow.Ellipsis, style = archivo(17, 600))
    if (tied) Text(stringResource(R.string.superset_short), color = colours.quiet, maxLines = 1, style = archivo(13))
}

@Composable
fun Modifier.reorderable(i: Int, reorder: Reorder): Modifier {
    val holds = reorder.holds(i)
    val target = reorder.offset(i)
    val away by animateFloatAsState(target, if (holds || reorder.held == null) snap() else spring(stiffness = Spring.StiffnessMediumLow))
    val y = if (holds || reorder.held == null) target else away
    val lift by animateFloatAsState(if (holds) 1.03f else 1f, tween(150))
    return zIndex(if (holds) 1f else 0f).offset { IntOffset(0, y.roundToInt()) }
        .then(if (reorder.held == null) Modifier else Modifier.height(closedRow))
        // Lifted, and a small bounce as it lands
        .graphicsLayer {
            scaleX = lift
            scaleY = lift
        }.bounces(!holds, 0.975f, 1.005f).then(if (!holds) Modifier else Modifier.shadow(12.dp, heldShape, clip = false).background(colours.muted, heldShape))
}

private val heldShape = object : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density) = with(density) {
        Outline.Rounded(RoundRect(8.dp.toPx(), 0f, size.width - 8.dp.toPx(), size.height, CornerRadius(12.dp.toPx())))
    }
}

// Three lines to drag a row by. change: the list, from what it is by then
@Composable
fun <T : Linkable<T>> DragHandle(
    item: T, name: String, list: List<T>, reorder: Reorder, modifier: Modifier = Modifier, landed: () -> Unit, change: ((List<T>) -> List<T>) -> Unit,
) {
    val i = list.indexOfFirst { it.key == item.key }
    val label = stringResource(R.string.move_named, name)
    val place = stringResource(R.string.place_of, i + 1, list.size)
    val (up, down) = stringResource(R.string.move_up) to stringResource(R.string.move_down)
    val now by rememberUpdatedState(list)
    val onChange by rememberUpdatedState(change)
    val onLanded by rememberUpdatedState(landed)
    val buzz = LocalHapticFeedback.current
    var here by remember { mutableStateOf<LayoutCoordinates?>(null) }

    val at = if (reorder.holds(i)) reorder.held?.at else null
    LaunchedEffect(at) { if (at != null) buzz.performHapticFeedback(HapticFeedbackType.SegmentTick) }

    fun finger(at: Offset): Float = reorder.place!!.localPositionOf(here!!, at).y
    Box(
        modifier.size(48.dp).onGloballyPositioned { here = it }.pointerInput(item.key) {
            detectVerticalDragGestures(
                onDragStart = { start ->
                    val k = now.indexOfFirst { it.key == item.key }
                    if (k >= 0) reorder.take(now, k, finger(Offset(0f, size.height / 2f)), finger(start))
                },
                onDragCancel = { reorder.held = null },
                onDragEnd = {
                    reorder.held?.let { held ->
                        reorder.held = null
                        onChange { it.landed(item.key, held.at) }
                        onLanded()
                    }
                },
            ) { change, _ ->
                change.consume()
                reorder.drag(now, finger(change.position))
            }
        }.clearAndSetSemantics {
            contentDescription = label
            stateDescription = place
            customActions = listOfNotNull(
                CustomAccessibilityAction(up) { onChange { it.moved(i, -1) }.let { true } }.takeIf { i > 0 },
                CustomAccessibilityAction(down) { onChange { it.moved(i, 1) }.let { true } }.takeIf { i + 1 < list.size },
            )
        },
        Alignment.Center,
    ) { Icon(painterResource(R.drawable.grip), null, Modifier.size(20.dp), colours.quiet) }
}
