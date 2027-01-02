package com.jetthomas.repnetic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

// A lift's line, its best marked in red. A point's i is its place from 0 to `length` - 1. onPick gets the one tapped,
// or null when it was picked already. ring: the colour behind the chart, so a dot stands clear of the line. said: the
// picture in words, for TalkBack
@Composable
fun LiftChart(
    points: List<LinePoint>, length: Int, said: String, modifier: Modifier = Modifier, at: Int? = null, ring: Color = colours.card, height: Dp = 120.dp,
    onPick: ((Int?) -> Unit)? = null,
) {
    val best = points.maxOf { it.value }
    val low = min(best - 10, points.minOf { it.value }) // at least 10 apart, so 1 kg up and down looks small
    fun x(i: Int) = (0.02f + i * 0.96f / (length - 1))
    val (ink, line) = colours.ink to colours.cardEdge
    val now by rememberUpdatedState(at)
    Canvas(
        modifier.fillMaxWidth().height(height).semantics { contentDescription = said }.then(
            if (onPick == null) Modifier else Modifier.pointerInput(points) {
                detectTapGestures { tap -> points.minBy { abs(x(it.i) * size.width - tap.x) }.i.let { onPick(if (it == now) null else it) } }
            },
        ),
    ) {
        fun spot(p: LinePoint) = Offset(x(p.i) * size.width, (0.06f + (best - p.value) * 0.88f / (best - low)) * size.height)
        fun dot(p: LinePoint, colour: Color) {
            drawCircle(ring, 7.dp.toPx(), spot(p))
            drawCircle(colour, 5.dp.toPx(), spot(p))
        }
        for (y in listOf(0.06f, 0.94f)) drawLine(line, Offset(0f, y * size.height), Offset(size.width, y * size.height), 1.dp.toPx())
        drawPath(through(points.map(::spot)), ink, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
        dot(points.first { it.value == best }, plateRed)
        points.find { it.i == at }?.let { dot(it, ink) }
    }
}

private fun through(spots: List<Offset>) = Path().apply { spots.forEachIndexed { i, at -> if (i == 0) moveTo(at.x, at.y) else lineTo(at.x, at.y) } }

// What's at the ends of a chart, and in its middle
@Composable
fun ChartDates(vararg dates: String, modifier: Modifier = Modifier) = OldestLeft {
    Row(modifier.fillMaxWidth().clearAndSetSemantics {}, Arrangement.SpaceBetween) {
        dates.forEach { Text(it, color = colours.quiet, style = archivo(12).copy(textDirection = TextDirection.Content)) }
    }
}

// The lines are drawn from left to right in every language, so what's beside them is too
@Composable
private fun OldestLeft(content: @Composable () -> Unit) = CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)

// An exercise's best estimated one-rep max in each workout that had it, oldest first
@Composable
fun BestBars(list: List<Best>, unit: WeightUnit) {
    val values = list.map { unit.fromKg(it.est1rmKg).roundToInt() }
    val best = values.max()
    val top = max(10f, ceil(best / 10f) * 10)
    val title = stringResource(R.string.one_rep_max, unit.name)
    val said = "$title: " + list.zip(values) { it, value -> "${dayOf(it.at).short}, $value" }.joinToString("; ")
    Column(Modifier.clearAndSetSemantics { contentDescription = said }, Arrangement.spacedBy(8.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, color = colours.ink, style = archivo(14, 600))
            Text(stringResource(R.string.best_of_last, list.size), color = colours.quiet, style = archivo(13))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("$best", Modifier.alignByBaseline(), colours.ink, style = archivo(36, 700, 75f))
            Text(stringResource(R.string.unit_best, unit.name), Modifier.alignByBaseline(), colours.quiet, style = archivo(14))
        }
        Column {
            CapText(1f) {
                OldestLeft {
                    Row(Modifier.fillMaxWidth().height(120.dp), Arrangement.spacedBy(if (list.size > 16) 2.dp else 6.dp), Alignment.Bottom) {
                        values.forEachIndexed { i, value ->
                            Column(Modifier.weight(1f), Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) {
                                // Over a dozen, the numbers would run into each other: only the best one's
                                if (list.size <= 12 || i == values.indexOf(best)) {
                                    Text("$value", Modifier.wrapContentWidth(unbounded = true), colours.quiet, maxLines = 1, softWrap = false, style = archivo(11).figures())
                                }
                                Box(Modifier.fillMaxWidth().height(96.dp * (value / top)).background(colours.ink, RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp)))
                            }
                        }
                    }
                }
            }
            HorizontalDivider(color = colours.fieldEdge)
        }
        ChartDates(*listOf(0, (list.size - 1) / 2, list.size - 1).map { dayOf(list[it].at).short }.toTypedArray())
    }
}

// The weigh-ins over time, spaced by date, read out above it: the latest, or the one under a finger drawn across it.
// goal is a dashed line, and the plot reaches it however far off it is
@Composable
fun WeightTrend(weights: List<WeighIn>, goalKg: Double?, unit: WeightUnit) {
    val say = rememberSay()
    val buzz = LocalHapticFeedback.current
    var at by remember { mutableStateOf<Int?>(null) }
    val values = weights.map { unit.fromKg(it.kg) }
    val goal = goalKg?.let(unit::fromKg)
    val all = values + listOfNotNull(goal)
    // At least 1 kg (or lb) top to bottom, so a day's water weight doesn't look like a cliff
    val pad = max(0.0, 1 - (all.max() - all.min())) / 2
    val (low, high) = floor(all.min() - pad) to ceil(all.max() + pad)
    val days = weights.map { LocalDate.parse(it.date) }
    val xs = days.map { (it.toEpochDay() - days[0].toEpochDay()).toFloat() / (days.last().toEpochDay() - days[0].toEpochDay()) }
    val now = at?.takeIf { it in weights.indices } ?: weights.lastIndex
    fun y(value: Double) = ((high - value) / (high - low)).toFloat()

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(2.dp)) {
            val by = tenth(unit.fromKg(weights.last().kg) - unit.fromKg(weights[0].kg))
            Text(
                if (by == 0.0) stringResource(R.string.no_change_since, days[0].short) else stringResource(R.string.since, moved(by, unit.name, say), days[0].short),
                color = colours.quiet, style = archivo(14),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("${plain(values[now])} $unit", Modifier.alignByBaseline(), colours.ink, style = archivo(28, 700, 75f).figures())
                Text(stringResource(R.string.on_day, days[now].withWeekday), Modifier.alignByBaseline(), colours.quiet, style = archivo(14))
            }
        }
        val said = stringResource(R.string.weight_in, unit.name) + ": " + days.zip(values) { day, value -> "${day.withWeekday}, ${plain(value)}" }.joinToString("; ")
        val word = stringResource(R.string.goal)
        val (ink, quiet, card, line) = listOf(colours.ink, colours.quiet, colours.card, colours.cardEdge)
        CapText(1.4f) {
            val measurer = rememberTextMeasurer()
            val small = archivo(12)
            Canvas(
                Modifier.fillMaxWidth().padding(vertical = 6.dp).height(140.dp).semantics { contentDescription = said }.pointerInput(weights) {
                    val (left, right) = 30.dp.toPx() to 6.dp.toPx()
                    fun move(x: Float) {
                        val to = (x - left) / (size.width - left - right)
                        val near = xs.indices.minBy { abs(xs[it] - to) }
                        if (near != at) buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
                        at = near
                    }
                    detectHorizontalDragGestures({ move(it.x) }, { at = null }, { at = null }) { change, _ -> move(change.position.x) }
                },
            ) {
                val left = 30.dp.toPx()
                val w = size.width - left - 6.dp.toPx()
                fun spot(i: Int) = Offset(left + xs[i] * w, y(values[i]) * size.height)
                fun text(text: String, colour: Color, place: (IntSize) -> Offset) = measurer.measure(text, small).let { drawText(it, colour, place(it.size)) }
                fun level(y: Float, colour: Color, dash: PathEffect? = null) = drawLine(colour, Offset(left, y), Offset(left + w, y), 1.dp.toPx(), pathEffect = dash)
                level(0f, line)
                level(size.height, line)
                text(plain(high), quiet) { Offset(left - 6.dp.toPx() - it.width, -it.height / 2f) }
                text(plain(low), quiet) { Offset(left - 6.dp.toPx() - it.width, size.height - it.height / 2f) }
                if (goal != null) {
                    val y = y(goal) * size.height
                    level(y, quiet, PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 3.dp.toPx())))
                    // At the left, clear of the latest weight, and under the line when there's no room over it
                    text(word, quiet) { Offset(left, if (y < it.height + 2.dp.toPx()) y + 2.dp.toPx() else y - it.height - 2.dp.toPx()) }
                }
                if (at != null) drawLine(quiet, Offset(spot(now).x, 0f), Offset(spot(now).x, size.height), 1.dp.toPx())
                drawPath(through(values.indices.map(::spot)), ink, style = Stroke(2.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
                drawCircle(card, 7.dp.toPx(), spot(now))
                drawCircle(ink, 5.dp.toPx(), spot(now))
            }
        }
        ChartDates(days[0].withWeekday, days.last().withWeekday, modifier = Modifier.padding(start = 30.dp))
    }
}

// "24 Dec" and "Thu 24 Dec", with the year only when it's far enough away to be unclear, as on the website
val LocalDate.isFar get() = abs(ChronoUnit.DAYS.between(this, LocalDate.now())) >= 300
val LocalDate.short get() = text(if (isFar) "dMMMy" else "dMMM")
val LocalDate.withWeekday get() = text(if (isFar) "EEEdMMMy" else "EEEdMMM")

// The app's texts, for the working-out that writes them
@Composable
fun rememberSay(): Say {
    val resources = LocalResources.current
    return remember(resources) { { id, args -> resources.getString(id, *args) } }
}
