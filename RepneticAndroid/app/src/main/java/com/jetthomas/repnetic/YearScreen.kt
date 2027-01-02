package com.jetthomas.repnetic

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import java.time.LocalDate
import java.time.YearMonth
import kotlin.math.roundToInt
import kotlinx.coroutines.launch

// "Your 2026": opens the member's year as one picture to share. Nothing until they've done enough that year; in January
// it's the year just ended. seasonal: only in December and January (Home)
@Composable
fun YearRow(seasonal: Boolean = false) {
    val member = LocalMember.current
    val stats = member.stats
    val today = LocalDate.now()
    val year = if (today.monthValue == 1) today.year - 1 else today.year
    val data = stats.years[year]
    var open by rememberSaveable { mutableStateOf(false) }
    if (seasonal && today.monthValue in 2..11) return
    LaunchedEffect(year) {
        if (!fails { stats.loadYear(year) }) member.settings.yearRow = if (stats.years.getValue(year).workouts.size >= YearReview.ENOUGH) year else 0
    }
    // Its place is held while it loads, once it has been here
    if (if (data == null) member.settings.yearRow != year else data.workouts.size < YearReview.ENOUGH) return
    Row(
        Modifier.panel().clip(RoundedCornerShape(16.dp)).clickable(data != null, role = Role.Button) { open = true }.padding(horizontal = 20.dp, vertical = 12.dp),
        Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
            Text(stringResource(R.string.your_year, "$year"), color = colours.ink, style = archivo(20, 700, 75f))
            Text(stringResource(R.string.your_year_about), color = colours.quiet, style = archivo(14))
        }
        Text(stringResource(R.string.open), Modifier.clearAndSetSemantics {}, colours.ink, style = archivo(14, 600))
    }
    if (open && data != null) YearScreen(year, data) { open = false }
}

@Composable
private fun YearScreen(year: Int, data: YearReview, close: () -> Unit) = Dialog(close, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val layer = rememberGraphicsLayer()
    var saving by remember { mutableStateOf(false) }
    val title = stringResource(R.string.my_year, "$year")
    val unit = LocalMember.current.settings.unit
    DarkIcons()
    Column(Modifier.fillMaxSize().background(colours.page).safeDrawingPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
        PillButton(stringResource(R.string.close), close, Modifier.align(Alignment.End).padding(horizontal = 16.dp))
        Box(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            YearCard(year, data, unit)
            // The same again at 1080 by 1920, a phone's screen, drawn only into the picture that's shared
            OffScreen(layer, Constraints.fixed(1080, 1920)) { YearCard(year, data, unit) }
        }
        Box(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            MainButton(stringResource(if (saving) R.string.making_picture else R.string.share), !saving, {
                saving = true
                scope.launch {
                    try {
                        context.share(layer.toImageBitmap().asAndroidBitmap(), "repnetic-$year", title)
                    } finally {
                        saving = false
                    }
                }
            })
        }
    }
}

// The phone's own icons at the top, dark on the light page: a dialog doesn't take the app's
@Composable
private fun DarkIcons() {
    val window = (LocalView.current.parent as? DialogWindowProvider)?.window ?: return
    val light = colours.onInk == colours.page
    SideEffect {
        WindowCompat.getInsetsController(window, window.decorView).run {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }
}

// The picture itself, which is also what's on screen. No name, photo or body weight, as it's made to be posted
@Composable
private fun YearCard(year: Int, data: YearReview, unit: WeightUnit) = CapText(1f) {
    val trained = data.workouts.map(::dayOf).toSet()
    val cars = (data.volumeKg / YearReview.CAR_KG).roundToInt()
    Column(Modifier.size(360.dp, 640.dp).background(colours.page).padding(start = 24.dp, top = 16.dp, end = 24.dp, bottom = 20.dp)) {
        Text(stringResource(R.string.my_year, "$year"), Modifier.padding(bottom = 12.dp).semantics { heading() }, colours.ink, style = archivo(40, 800, 75f))
        YearDots(year, trained, data.records.map(::dayOf).toSet())
        Row(Modifier.padding(start = 32.dp, top = 8.dp).clearAndSetSemantics {}, Arrangement.spacedBy(16.dp)) {
            for ((name, colour) in listOf(R.string.trained_days to colours.ink, R.string.new_record to plateRed)) Row(horizontalArrangement = Arrangement.spacedBy(7.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(7.dp).background(colour, CircleShape))
                Text(stringResource(name), color = colours.quiet, style = archivo(12))
            }
        }
        Spacer(Modifier.weight(1f))
        Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(6.dp)) {
            Text(whole(unit.fromKg(data.volumeKg)), Modifier.alignByBaseline(), colours.ink, maxLines = 1, softWrap = false, style = archivo(48, 800, 75f).figures())
            Text(stringResource(R.string.unit_lifted, unit.name), Modifier.alignByBaseline(), colours.ink, maxLines = 1, style = archivo(16, 600))
        }
        if (cars > 0) Text(if (cars == 1) stringResource(R.string.as_a_car) else stringResource(R.string.as_cars, whole(cars)), color = colours.quiet, style = archivo(14))
        HorizontalDivider(Modifier.padding(top = 16.dp, bottom = 12.dp), color = colours.cardEdge)
        Row {
            for ((name, value) in listOf(
                R.string.workouts to "${data.workouts.size}", R.string.hours_label to if (data.durationSec > 0) "${(data.durationSec / 3600.0).roundToInt()}" else "–",
                R.string.weeks_in_a_row to "${longestStreak(trained)}",
            )) Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
                Text(stringResource(name), color = colours.quiet, maxLines = 1, style = archivo(12))
                Text(value, color = colours.ink, style = archivo(24, 800, 75f))
            }
        }
        HorizontalDivider(Modifier.padding(vertical = 12.dp), color = colours.cardEdge)
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            data.lifts.forEach { Line(it.name, colours.ink, "${whole(unit.fromKg(it.est1rmKg))} $unit") }
            data.muscle?.let { Line(stringResource(R.string.most_trained), colours.quiet, named(it).capitalizedFirst) }
        }
        Spacer(Modifier.weight(1f))
        Row {
            Text(stringResource(R.string.app_name), Modifier.weight(1f).alignByBaseline(), colours.ink, style = archivo(18, 700, 75f))
            Text("repnetic.app", Modifier.alignByBaseline(), colours.quiet, style = archivo(13))
        }
    }
}

@Composable
private fun Line(name: String, colour: Color, value: String) = Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(16.dp)) {
    Text(name, Modifier.weight(1f), colour, maxLines = 1, overflow = TextOverflow.Ellipsis, style = archivo(14))
    Text(value, color = colours.ink, style = archivo(14, 700))
}

// A dot for every day, a row a month
@Composable
private fun YearDots(year: Int, trained: Set<LocalDate>, records: Set<LocalDate>) {
    val measurer = rememberTextMeasurer()
    val said = stringResource(R.string.year_said, trained.size, "$year", records.size)
    val today = LocalDate.now()
    val (ink, quiet) = colours.ink to colours.quiet
    val off = ink.copy(alpha = if (colours.onInk == colours.page) 0.055f else 0.17f)
    val small = archivo(12)
    Canvas(Modifier.fillMaxWidth().aspectRatio(312 / 158f).semantics { contentDescription = said }) {
        val unit = size.width / 312
        for (month in 1..12) {
            val y = (month * 13 - 6) * unit
            val name = measurer.measure(LocalDate.of(year, month, 1).text("MMM"), small)
            drawText(name, quiet, Offset(0f, y - name.size.height / 2))
            for (n in 1..YearMonth.of(year, month).lengthOfMonth()) {
                val day = LocalDate.of(year, month, n)
                val did = day in records || day in trained
                drawCircle(if (day in records) plateRed else if (did) ink else off, (if (!did && day > today) 1.1f else 3.4f) * unit, Offset((35.4f + (n - 1) * 9.1f) * unit, y))
            }
        }
    }
}
