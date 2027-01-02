package com.jetthomas.repnetic

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlin.math.roundToInt
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

// How training goes: the year in one picture, the lifts, the records, food next to training, and the muscles trained.
// from: Home or Account, to go back to
@Composable
fun ProgressScreen(from: TabName, back: () -> Unit) {
    val member = LocalMember.current
    val stats = member.stats
    var noInsights by remember { mutableStateOf(false) } // couldn't load
    var noRecords by remember { mutableStateOf(false) }
    suspend fun loadInsights() {
        if (member.plus) noInsights = fails(stats::loadInsights)
    }
    suspend fun loadRecords() {
        noRecords = fails(stats::loadRecords)
    }
    suspend fun load() = coroutineScope {
        launch { loadInsights() }
        loadRecords()
    }
    LaunchedEffect(stats) { load() }

    RefreshPage(::load) {
        BackTitle(if (from == TabName.Account) R.string.back_to_account else R.string.back_to_home, R.string.progress, back)
        if (member.workouts.days?.isEmpty() == true && stats.records.isNullOrEmpty()) NothingYet() else {
            val settings = member.settings
            if (settings.showsWorkout) {
                YearRow()
                if (member.plus) LiftsCard(noInsights, ::loadInsights)
                RecordsCard(noRecords, ::loadRecords)
            }
            if (member.plus && settings.showsWorkout && settings.showsCalories) WorkingCard(noInsights, ::loadInsights)
            MusclesCard()
            if (!member.plus) MoreWithPlus()
        }
    }
}

suspend fun fails(load: suspend () -> Unit): Boolean = try {
    load()
    false
} catch (_: ApiError) {
    true
}

// A page over a tab's own, which loads again when it's pulled down
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RefreshPage(load: suspend () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val scope = rememberCoroutineScope()
    var pulled by remember { mutableStateOf(false) }
    PullToRefreshBox(pulled, {
        pulled = true
        scope.launch {
            load()
            pulled = false
        }
    }, Modifier.fillMaxSize().background(colours.page)) { Page(content) }
}

@Composable
fun BackTitle(back: Int, title: Int, onBack: () -> Unit) = Column {
    QuietButton(stringResource(back), Modifier.offset(x = (-12).dp, y = (-8).dp), quiet = true, onClick = onBack)
    Heading(stringResource(title), 32)
}

// What each card is made of

@Composable
private fun CardTop(title: Int, about: String? = null) = SheetTitle(stringResource(title), about)

@Composable
fun LoadFailed(what: Int, retry: suspend () -> Unit) = LoadFailed(stringResource(what), retry)

@Composable
fun LoadFailed(what: String, retry: suspend () -> Unit) {
    val scope = rememberCoroutineScope()
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(what, color = colours.ink, style = archivo(14))
        PillButton(stringResource(R.string.try_again), { scope.launch { retry() } })
    }
}

// A lift's name and its number, which can be tapped
@Composable
private fun LiftRow(name: String, sub: String, value: String, isNew: Boolean = false, modifier: Modifier = Modifier) = Row(
    modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 12.dp, vertical = 8.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
) {
    Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
        Text(name, color = colours.ink, style = archivo(16))
        Text(sub, color = if (isNew) colours.redText else colours.quiet, style = archivo(13))
    }
    Text(value, color = colours.ink, maxLines = 1, style = archivo(16, 600).figures())
}

// Rows that reach 12 past the card's own padding, for the grey behind the one picked
private fun Modifier.outTo(more: Dp) = layout { what, limits ->
    val by = more.roundToPx() * 2
    val placed = what.measure(limits.copy(maxWidth = limits.maxWidth + by, minWidth = limits.maxWidth + by))
    layout(limits.maxWidth, placed.height) { placed.place(-by / 2, 0) }
}

@Composable
private fun RowsWaiting() {
    val loading = stringResource(R.string.loading)
    Column(Modifier.clearAndSetSemantics { contentDescription = loading }) {
        for (width in listOf(112, 180, 150)) Row(Modifier.fillMaxWidth().height(56.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Grey(16.dp, Modifier.width(width.dp))
                Grey(12.dp, Modifier.width(76.dp))
            }
            Grey(16.dp, Modifier.width(52.dp))
        }
    }
}

// A name with a word under it, its bar, and its number. The bar goes under them in the largest text sizes
@Composable
private fun BarRow(name: String, note: String, value: String, noteColour: Color = colours.quiet, valueWidth: Dp = 34.dp, bar: @Composable () -> Unit) {
    val scale = LocalDensity.current.fontScale

    @Composable
    fun words(modifier: Modifier) = Column(modifier, Arrangement.spacedBy(2.dp)) {
        Text(name, color = colours.ink, style = archivo(15))
        Text(note, color = noteColour, style = archivo(12, 600))
    }

    @Composable
    fun number(modifier: Modifier) = Text(value, modifier, colours.ink, textAlign = TextAlign.End, maxLines = 1, softWrap = false, style = archivo(15, 600).figures())
    if (scale > 1.3f) Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            words(Modifier.weight(1f))
            number(Modifier)
        }
        bar()
    } else Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
        words(Modifier.width(112.dp * scale))
        Box(Modifier.weight(1f)) { bar() }
        number(Modifier.width(valueWidth * scale))
    }
}

// Your lifts

@Composable
private fun LiftsCard(failed: Boolean, retry: suspend () -> Unit) {
    val member = LocalMember.current
    val say = rememberSay()
    val buzz = LocalHapticFeedback.current
    val unit = member.settings.unit
    val insights = member.stats.insights
    val lifts = remember(insights, unit) { insights?.trends(unit).orEmpty() }
    var picked by rememberSaveable { mutableIntStateOf(0) }
    var week by remember { mutableStateOf<Int?>(null) } // tapped on the chart
    val about = stringResource(R.string.your_lifts_about)
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        if (insights == null && failed) {
            CardTop(R.string.your_lifts)
            LoadFailed(R.string.lifts_failed, retry)
        } else if (insights == null) {
            CardTop(R.string.your_lifts, about)
            Column(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(8.dp)) {
                Grey(16.dp, Modifier.width(132.dp))
                Grey(36.dp, Modifier.width(104.dp))
                Column(Modifier.height(128.dp).padding(top = 15.dp, bottom = 7.dp), Arrangement.SpaceBetween) {
                    HorizontalDivider(color = colours.cardEdge)
                    HorizontalDivider(color = colours.cardEdge)
                }
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { repeat(2) { Grey(12.dp, Modifier.width(40.dp)) } }
                Key()
            }
            RowsWaiting()
        } else if (insights.lifts == null) {
            CardTop(R.string.your_lifts, stringResource(R.string.your_lifts_plus))
            PlusNote(stringResource(R.string.this_chart))
        } else if (lifts.isEmpty()) {
            CardTop(R.string.your_lifts, stringResource(R.string.your_lifts_none))
        } else {
            val shown = picked.takeIf { it in lifts.indices } ?: 0
            val lift = lifts[shown]
            val weeks = insights.weeks.takeLast(LiftTrend.WEEKS).map { LocalDate.parse(it.week).short }
            val at = lift.points.find { it.i == week }
            CardTop(R.string.your_lifts, about)
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(lift.name, Modifier.semantics { heading() }, colours.ink, style = archivo(16, 600))
                    Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(10.dp)) {
                        Text("${(at ?: lift.points.last()).value} $unit", Modifier.alignByBaseline(), colours.ink, maxLines = 1, softWrap = false, style = archivo(36, 700, 75f).figures())
                        Text(
                            if (at != null) stringResource(R.string.week_of, weeks[at.i]) else stringResource(R.string.in_weeks, lift.change(unit, say), LiftTrend.WEEKS - lift.points[0].i),
                            Modifier.alignByBaseline(), colours.quiet, style = archivo(15),
                        )
                    }
                }
                LiftChart(
                    lift.points, LiftTrend.WEEKS, stringResource(R.string.best_each_week, lift.points.joinToString("; ") { "${weeks[it.i]}, ${it.value} $unit" }),
                    Modifier.padding(top = 8.dp), week,
                ) {
                    buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
                    week = it
                }
                ChartDates(weeks.first(), weeks.last())
                Key()
            }
            Column(Modifier.outTo(12.dp).selectableGroup()) {
                lifts.forEachIndexed { i, it ->
                    LiftRow(it.name, it.change(unit, say), "${it.points.last().value} $unit", modifier = Modifier.clip(RoundedCornerShape(12.dp))
                        .background(if (i == shown) colours.muted else Color.Transparent).selectable(i == shown, role = Role.RadioButton) {
                            picked = i
                            week = null
                        })
                }
            }
        }
    }
}

@Composable
private fun Key() = Row(Modifier.padding(top = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
    Box(Modifier.size(10.dp).background(plateRed, CircleShape))
    Text(stringResource(R.string.best_in_12_weeks), color = colours.quiet, style = archivo(13))
}

// Personal records

@Composable
private fun RecordsCard(failed: Boolean, retry: suspend () -> Unit) {
    val member = LocalMember.current
    val unit = member.settings.unit
    val records = member.stats.records
    var all by rememberSaveable { mutableStateOf(false) }
    var open by rememberSaveable { mutableStateOf<Int?>(null) }
    Column(Modifier.panel().animateContentSize().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        CardTop(R.string.records, if (records == null && failed) null else stringResource(if (records?.isEmpty() == true) R.string.records_none else R.string.records_about))
        if (records == null) {
            if (failed) LoadFailed(R.string.records_failed, retry) else RowsWaiting()
        } else {
            if (records.isNotEmpty()) Column(Modifier.outTo(12.dp)) {
                for (r in if (all) records else records.take(3)) key(r.exerciseId) {
                    val isOpen = open == r.exerciseId
                    val day = dayOf(r.at).short
                    val state = stringResource(if (isOpen) R.string.open else R.string.closed)
                    Column(Modifier.clip(RoundedCornerShape(12.dp)).background(if (isOpen) colours.muted else Color.Transparent)) {
                        LiftRow(
                            r.name, if (r.isNew()) stringResource(R.string.new_on, day) else day,
                            r.reps?.let { pluralStringResource(R.plurals.reps_done, it, it) } ?: "${unit.fromKg(r.est1rmKg ?: 0.0).roundToInt()} $unit", r.isNew(),
                            Modifier.clickable(role = Role.Button) { open = if (isOpen) null else r.exerciseId }.semantics { stateDescription = state },
                        )
                        if (isOpen) RecordMore(r, unit)
                    }
                }
            }
            if (records.size > 3) {
                MainButton(if (all) stringResource(R.string.show_fewer) else stringResource(R.string.show_all_count, records.size), true, { all = !all }, outline = true)
            }
        }
    }
}

// Its heaviest set and, with Plus, its best in each of the last 50 workouts: in reps when that's what the record is
@Composable
private fun RecordMore(record: Record, unit: WeightUnit) {
    val member = LocalMember.current
    var failed by remember { mutableStateOf(false) }
    suspend fun load() {
        failed = fails { member.stats.loadProgress(record.exerciseId) }
    }
    LaunchedEffect(Unit) { if (member.plus) load() }
    Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 16.dp), Arrangement.spacedBy(8.dp)) {
        val list = member.stats.progress[record.exerciseId]
        if (member.plus && list != null) {
            val bests = list.map { it.at to if (record.reps != null) it.reps ?: 0 else unit.fromKg(it.est1rmKg).roundToInt() }.filter { it.second > 0 }
            if (bests.size < 3) Text(stringResource(R.string.log_in_3), color = colours.quiet, style = archivo(13)) else {
                val of = if (record.reps != null) stringResource(R.string.reps_word) else unit.name
                LiftChart(
                    bests.mapIndexed { i, best -> LinePoint(i, best.second) }, bests.size,
                    stringResource(R.string.best_each_workout, bests.joinToString("; ") { (at, value) -> "${dayOf(at).short}, $value $of" }),
                    Modifier.padding(top = 8.dp), ring = colours.muted, height = 96.dp,
                )
                ChartDates(dayOf(bests.first().first).short, dayOf(bests.last().first).short)
            }
        } else if (member.plus) {
            if (failed) LoadFailed(R.string.chart_failed, ::load) else Box(Modifier.padding(top = 8.dp, bottom = 24.dp).fillMaxWidth().height(96.dp).background(colours.card, RoundedCornerShape(8.dp)))
        }
        record.heaviest?.let {
            val weight = (if (record.equipment == "body only") "+" else "") + plain(unit.fromKg(it.weightKg))
            Text(stringResource(R.string.heaviest_set, weight, unit.name, it.reps, dayOf(it.at).short), color = colours.quiet, style = archivo(13))
        }
        if (!member.plus) PlusNote(stringResource(R.string.this_chart))
    }
}

// What's working

@Composable
private fun WorkingCard(failed: Boolean, retry: suspend () -> Unit) {
    val member = LocalMember.current
    val say = rememberSay()
    val unit = member.settings.unit
    val insights = member.stats.insights
    val patterns = remember(insights, unit) { insights?.patterns(unit, say).orEmpty() }
    val good = insights?.good ?: 0
    var all by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        if (insights == null) {
            CardTop(R.string.whats_working)
            if (failed) LoadFailed(R.string.whats_working_failed, retry) else RowsWaiting()
        } else if (good < Insights.WEEKS) {
            CardTop(R.string.whats_working, stringResource(R.string.whats_working_about, Insights.WEEKS))
            Text(stringResource(R.string.weeks_so_far, good, Insights.WEEKS), color = colours.ink, style = archivo(16, 600))
            CapText(1.3f) {
                Row(Modifier.clearAndSetSemantics {}) {
                    repeat(Insights.WEEKS) { i ->
                        Box(Modifier.weight(1f), Alignment.Center) {
                            Box(
                                Modifier.size(36.dp).background(if (i < good) plateRed else if (i == good) colours.ink else Color.Transparent, CircleShape)
                                    .border(1.dp, if (i > good) colours.cardEdge else Color.Transparent, CircleShape),
                                Alignment.Center,
                            ) {
                                if (i < good) Icon(painterResource(R.drawable.tick), null, Modifier.size(18.dp), Color.White)
                                else Text("${i + 1}", color = if (i == good) colours.onInk else colours.quiet, style = archivo(14, 600))
                            }
                        }
                    }
                }
            }
            Text(insights.thisWeek(say), color = colours.quiet, style = archivo(14))
        } else if (insights.lifts == null) {
            CardTop(R.string.whats_working, stringResource(R.string.whats_working_enough))
            PlusNote(stringResource(R.string.whats_working))
        } else {
            CardTop(R.string.whats_working, stringResource(R.string.whats_working_from, good))
            if (patterns.isEmpty()) Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(stringResource(R.string.nothing_stands_out), color = colours.ink, style = archivo(16, 600))
                Text(stringResource(R.string.nothing_stands_out_about), color = colours.quiet, style = archivo(14))
            } else {
                patterns.take(if (all) patterns.size else 1).forEachIndexed { i, pattern ->
                    if (i > 0) HorizontalDivider(color = colours.cardEdge)
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(pattern.title, Modifier.semantics { heading() }, colours.ink, style = archivo(16, 600))
                        Text(pattern.measure, color = colours.quiet, style = archivo(13))
                        Column(Modifier.padding(top = 12.dp), Arrangement.spacedBy(14.dp)) {
                            pattern.rows.forEachIndexed { j, row ->
                                BarRow(row.label, stringResource(R.string.weeks_count, row.weeks), row.text, valueWidth = 58.dp) {
                                    Meter((row.value / pattern.rows[0].value).toFloat(), if (j == 0) plateRed else colours.quiet)
                                }
                            }
                        }
                    }
                }
                Text(stringResource(R.string.not_proof), color = colours.quiet, style = archivo(14))
                if (patterns.size > 1) {
                    MainButton(if (all) stringResource(R.string.show_less) else stringResource(R.string.show_all_count, patterns.size), true, { all = !all }, outline = true)
                }
            }
        }
    }
}

// Muscles trained

@Composable
private fun MusclesCard() {
    val member = LocalMember.current
    val say = rememberSay()
    val buzz = LocalHapticFeedback.current
    val stats = member.stats
    val plus = member.plus
    var days by rememberSaveable { mutableIntStateOf(if (plus) 7 else 30) }
    var shown by remember { mutableIntStateOf(days) } // the days last loaded: they stay until the ones picked arrive
    var muscle by rememberSaveable { mutableStateOf<String?>(null) }
    var failed by remember { mutableStateOf(false) }
    suspend fun load() {
        failed = fails { stats.loadMuscles(days) }
        if (days in stats.muscles) shown = days
    }
    LaunchedEffect(days) { load() }

    val averaged = plus && days > 7
    val from = if (days in stats.muscles) days else shown
    val rows = stats.muscles[from]
    val weekly = Muscle.aWeek(rows.orEmpty(), from)
    val aWeek = weekly.associate { it.muscle to it.sets }
    val counts = rows.orEmpty().associate { it.muscle to it.sets }
    Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        val sets = stringResource(if (averaged) R.string.sets_on_average else R.string.sets_in_last, days)
        CardTop(R.string.muscles_trained, stringResource(if (plus) R.string.between_lines else R.string.redder_muscle, sets))
        PickButton(stringResource(R.string.days_to_show), (if (plus) listOf(7, 30, 90, 365) else listOf(7, 30)).map { it to stringResource(R.string.last_days, it) }, days, boxed = true) { days = it }
        if (rows == null && failed) LoadFailed(R.string.muscles_failed, ::load) else {
            Column(Modifier.clearAndSetSemantics {}, Arrangement.spacedBy(12.dp)) {
                BodyMap(aWeek.mapValues { Week.shade(it.value) }, height = 300, labels = true, cut = colours.hero, picked = muscle) {
                    buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
                    muscle = if (it == muscle) null else it
                }
                val n = (if (plus) aWeek else counts)[muscle] ?: 0.0
                val ink = SpanStyle(colours.ink)
                val name = muscle?.let(::named)?.capitalizedFirst
                val line = when {
                    n == 0.0 -> stringResource(R.string.not_trained_word)
                    averaged -> if (n == 1.0) stringResource(R.string.set_a_week) else stringResource(R.string.sets_a_week, plain(n))
                    else -> if (n == 1.0) stringResource(R.string.set_one) else stringResource(R.string.sets_many, plain(n))
                }
                val none = stringResource(R.string.tap_a_muscle)
                Text(buildAnnotatedString {
                    if (name == null) append(none) else {
                        withStyle(ink) { append("$name ") }
                        append(line)
                    }
                }, Modifier.fillMaxWidth(), colours.quiet, textAlign = TextAlign.Center, style = archivo(14))
            }
            if (rows == null) RowsWaiting() else if (plus) Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                val dashes = colours.quiet
                weekly.forEach { r ->
                    BarRow(
                        named(r.muscle).capitalizedFirst, Muscle.note(r.sets, say), plain(r.sets),
                        if (r.sets < Muscle.target.start) colours.quiet else if (r.sets > Muscle.target.endInclusive) colours.redText else colours.right,
                    ) {
                        // The bar runs to a quarter past the target, so between the dashed lines is 10 to 20
                        Box(Modifier.drawWithContent {
                            drawContent()
                            for (part in listOf(0.4f, 0.8f)) drawLine(
                                dashes, Offset(size.width * part, -4.dp.toPx()), Offset(size.width * part, size.height + 4.dp.toPx()), 1.dp.toPx(),
                                pathEffect = PathEffect.dashPathEffect(floatArrayOf(3.dp.toPx(), 2.dp.toPx())),
                            )
                        }) { Meter((r.sets / 25).toFloat(), plateRed) }
                    }
                }
            } else Counted(counts, from)
        }
    }
}

@Composable
private fun Counted(counts: Map<String, Double>, days: Int) {
    val (trained, not) = Muscle.all.partition { (counts[it] ?: 0.0) > 0 }
    if (trained.isEmpty()) Text(stringResource(R.string.nothing_logged, days), color = colours.quiet, style = archivo(14)) else {
        Column {
            trained.sortedByDescending { counts[it] }.forEach { muscle ->
                HorizontalDivider(color = colours.cardEdge)
                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp).semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
                    Text(named(muscle).capitalizedFirst, Modifier.weight(1f), colours.ink, style = archivo(15))
                    Text(plain(counts.getValue(muscle)), color = colours.ink, style = archivo(15, 600).figures())
                }
            }
        }
        if (not.isNotEmpty()) Text(stringResource(R.string.not_trained, not.joinToString()), color = colours.quiet, style = archivo(14))
    }
}

// Without Plus, and without a workout

@Composable
private fun MoreWithPlus() = Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp)) {
    CardTop(R.string.more_with_plus)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        for (line in listOf(R.string.plus_chart, R.string.plus_working, R.string.plus_sets, R.string.plus_history)) Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Icon(painterResource(R.drawable.tick), null, Modifier.padding(top = 2.dp).size(18.dp), colours.right)
            Text(stringResource(line), color = colours.ink, style = archivo(15))
        }
    }
}

@Composable
private fun NothingYet() {
    val member = LocalMember.current
    Column(Modifier.hero().padding(20.dp), Arrangement.spacedBy(16.dp)) {
        BodyMap(emptyMap(), Modifier.clearAndSetSemantics {}, 270, labels = true, cut = colours.hero)
        CardTop(R.string.progress_starts, stringResource(R.string.progress_starts_about))
        MainButton(stringResource(R.string.start_workout), true, { member.go(TabName.Workout) }, red = true) {
            Icon(painterResource(R.drawable.play), null, Modifier.padding(end = 6.dp).size(20.dp))
        }
    }
}
