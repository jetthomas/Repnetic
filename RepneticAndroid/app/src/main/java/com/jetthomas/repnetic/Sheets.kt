package com.jetthomas.repnetic

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.text.DecimalFormatSymbols
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import kotlin.math.min
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Every pop-up slides up from the bottom, as the website's do on a phone. close: slides it back down, then does
// something, which may open another. locked: while it's saving, or has changes that would be lost
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(onClose: () -> Unit, locked: Boolean = false, content: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(
        onClose, sheetState = state, sheetGesturesEnabled = !locked, containerColor = colours.card,
        // Not ignored in onClose: by then it's off the screen, and its shade would stay over the page
        properties = ModalBottomSheetProperties(shouldDismissOnClickOutside = !locked),
    ) {
        BackHandler(locked) {} // the property for this one closes the window all the same
        content { then ->
            scope.launch {
                state.hide()
                onClose()
                then()
            }
        }
    }
}

// One as tall as what's in it
@Composable
fun FittedSheet(onClose: () -> Unit, content: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit) = Sheet(onClose) { close ->
    Column(Modifier.imePadding().verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 20.dp), Arrangement.spacedBy(16.dp)) { content(close) }
}

// A form over the whole screen, with its buttons always in reach, over the keyboard too. fits: only as tall as what's in it
@Composable
fun FormSheet(
    onClose: () -> Unit, saving: Boolean, fits: Boolean = false, foot: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit,
    content: @Composable ColumnScope.(close: (then: () -> Unit) -> Unit) -> Unit,
) = Sheet(onClose, saving) { close ->
    Column((if (fits) Modifier else Modifier.fillMaxSize()).imePadding()) {
        Column(Modifier.weight(1f, !fits).verticalScroll(rememberScrollState()).padding(start = 20.dp, end = 20.dp, bottom = 20.dp), Arrangement.spacedBy(16.dp)) { content(close) }
        HorizontalDivider(color = colours.cardEdge)
        Column(Modifier.padding(horizontal = 20.dp, vertical = 12.dp), Arrangement.spacedBy(8.dp)) { foot(close) }
    }
}

@Composable
fun SheetTitle(text: String, about: String? = null) = Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Heading(text, 22)
    if (about != null) Text(about, color = colours.quiet, style = archivo(14))
}

@Composable
fun SideBySide(left: @Composable () -> Unit, right: @Composable () -> Unit) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Box(Modifier.weight(1f)) { left() }
    Box(Modifier.weight(1f)) { right() }
}

// One of a few, side by side
@Composable
fun <T> Segmented(options: List<Pair<T, String>>, picked: T?, onPick: (T) -> Unit) {
    val i = options.indexOfFirst { it.first == picked }
    // What's behind the one picked slides to the next
    val at by key(i < 0) { animateFloatAsState(i.toFloat(), spring(stiffness = Spring.StiffnessMediumLow)) }
    val ink = colours.ink
    Row(
        Modifier.group().padding(4.dp).selectableGroup().drawBehind {
            if (i < 0) return@drawBehind
            val wide = (size.width - 4.dp.toPx() * (options.size - 1)) / options.size
            val x = at * (wide + 4.dp.toPx())
            drawRoundRect(ink, Offset(if (layoutDirection == LayoutDirection.Rtl) size.width - wide - x else x, 0f), Size(wide, size.height), CornerRadius(8.dp.toPx()))
        },
        Arrangement.spacedBy(4.dp),
    ) {
        CapText(1.1f) {
            options.forEach { (value, name) ->
                val on = value == picked
                Box(
                    Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).selectable(on, role = Role.RadioButton) { onPick(value) }.heightIn(min = 48.dp).padding(horizontal = 2.dp),
                    Alignment.Center,
                ) {
                    val words by animateColorAsState(if (on) colours.onInk else colours.quiet)
                    Text(name, color = words, textAlign = TextAlign.Center, style = archivo(13, 600))
                }
            }
        }
    }
}

class Pick(val title: String, val about: String, val on: Boolean)

// One of a few, each with a line about it
@Composable
fun Picks(options: List<Pick>, onPick: (Int) -> Unit) = Column(Modifier.selectableGroup(), Arrangement.spacedBy(8.dp)) {
    options.forEachIndexed { i, option ->
        val shape = RoundedCornerShape(16.dp)
        Row(
            Modifier.fillMaxWidth().clip(shape).background(if (option.on) colours.muted else colours.inset).border(1.dp, if (option.on) colours.ink else colours.cardEdge, shape)
                .selectable(option.on, role = Role.RadioButton) { onPick(i) }.heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
        ) {
            Box(Modifier.size(20.dp).border(if (option.on) 6.dp else 2.dp, if (option.on) colours.ink else colours.fieldEdge, CircleShape))
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(option.title, color = colours.ink, style = archivo(16, 600))
                Text(option.about, color = colours.quiet, style = archivo(13))
            }
        }
    }
}

// How far through a few steps they are
@Composable
fun StepBar(step: Int) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        for (i in 1..4) Box(Modifier.weight(1f).height(4.dp).background(if (i <= step) colours.ink else colours.muted, CircleShape))
    }
    Text(stringResource(R.string.step_of, step), color = colours.quiet, style = archivo(13))
}

// A narrow box for a number in a row of them. What's wrong with it goes under the row
@Composable
fun NumberBox(label: String, value: String, modifier: Modifier = Modifier, hint: String = "", decimal: Boolean = false, most: Int = 4, wrong: Boolean = false, set: (String) -> Unit) {
    val mark = remember { DecimalFormatSymbols.getInstance(Words.locale).decimalSeparator.toString() }
    TextBox(
        if (decimal) value.replace(".", mark) else value, label, { if (decimal) cleanWeight(it) else cleanReps(it)?.takeIf { text -> text.length <= most } }, set, modifier, hint,
        archivo(16).copy(textAlign = TextAlign.Center), KeyboardOptions(keyboardType = if (decimal) KeyboardType.Decimal else KeyboardType.Number, imeAction = ImeAction.Done), wrong = wrong,
    )
}

// Under something that's part of Plus, for a member without it
@Composable
fun PlusNote(feature: String) = Text(stringResource(R.string.part_of_plus, feature), color = colours.quiet, style = archivo(14))

// Figures side by side, each under its name
@Composable
fun Figures(list: List<Pair<String, String>>) = CapText(1.3f) {
    Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        list.forEach { (name, value) ->
            Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(2.dp)) {
                Text(name, color = colours.quiet, style = archivo(13))
                Text(value, color = colours.ink, maxLines = 1, style = archivo(28, 700, 75f).figures())
            }
        }
    }
}

// onChange null: the row it's in does the switching
@Composable
fun RedSwitch(on: Boolean, modifier: Modifier = Modifier, onChange: ((Boolean) -> Unit)?) = Switch(
    on, onChange, modifier,
    colors = SwitchDefaults.colors(
        checkedTrackColor = plateRed, checkedThumbColor = Color.White, uncheckedTrackColor = colours.muted, uncheckedThumbColor = colours.quiet,
        uncheckedBorderColor = colours.fieldEdge,
    ),
)

// Something still loading
@Composable
fun Grey(height: Dp, modifier: Modifier = Modifier.fillMaxWidth(), radius: Dp = 6.dp) =
    Box(modifier.height(height).background(colours.muted, RoundedCornerShape(radius)))

@Composable
fun Busy() = Box(Modifier.fillMaxWidth().padding(24.dp), Alignment.Center) { CircularProgressIndicator(Modifier.size(28.dp), colours.quiet) }

// Adds one more of what's above it
@Composable
fun DashedButton(text: String, onClick: () -> Unit) {
    val edge = colours.fieldEdge
    Text(
        text,
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = onClick).drawBehind {
            val dash = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 4.dp.toPx())))
            drawRoundRect(edge, cornerRadius = CornerRadius(12.dp.toPx()), style = dash)
        }.padding(vertical = 14.dp),
        colours.quiet, textAlign = TextAlign.Center, style = archivo(14, 500),
    )
}

// A line in a menu. hint: at its end. picked: the one of a list that's in use
class MenuAction(val label: String, val hint: String? = null, val danger: Boolean = false, val picked: Boolean? = null, val run: () -> Unit)

// A thing's name and what can be done with it, or a list to pick from, each a full-width row
@Composable
fun MenuSheet(title: String, actions: List<MenuAction>, onClose: () -> Unit, facts: @Composable ColumnScope.() -> Unit = {}) = FittedSheet(onClose) { close ->
    Heading(title, 22)
    facts()
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        actions.forEach { action ->
            val shape = RoundedCornerShape(12.dp)
            Row(
                Modifier.fillMaxWidth().clip(shape).background(colours.muted).border(1.dp, if (action.picked == true) colours.ink else colours.cardEdge, shape)
                    .then(
                        if (action.picked == null) Modifier.clickable(role = Role.Button) { close(action.run) }
                        else Modifier.selectable(action.picked, role = Role.RadioButton) { close(action.run) },
                    )
                    .heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 12.dp),
                Arrangement.spacedBy(12.dp), Alignment.CenterVertically,
            ) {
                Text(action.label, Modifier.weight(1f), if (action.danger) colours.wrong else colours.ink, style = archivo(16, 500))
                action.hint?.let { Text(it, color = colours.quiet, style = archivo(15)) }
                if (action.picked == true) Icon(painterResource(R.drawable.tick), null, Modifier.size(18.dp), colours.ink)
            }
        }
    }
    MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
}

// Asks first, for something that can't be undone
@Composable
fun Confirm(title: String, body: String, yes: String, onYes: () -> Unit, onDone: () -> Unit) = FittedSheet(onDone) { close ->
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Heading(title, 22)
        Text(body, Modifier.padding(bottom = 12.dp), colours.quiet, style = archivo(15))
        MainButton(yes, true, { close(onYes) }, red = true)
        MainButton(stringResource(R.string.cancel), true, { close {} }, outline = true)
    }
}

// What's picked out of a few, and a tap opens the list. boxed: as wide as the text boxes beside it
@Composable
fun <T> PickButton(label: String, options: List<Pair<T, String>>, picked: T, boxed: Boolean = false, onPick: (T) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val keys = LocalFocusManager.current
    val now = options.firstOrNull { it.first == picked }?.second.orEmpty()
    val shape = RoundedCornerShape(8.dp)
    Row(
        (if (boxed) Modifier.boxed() else Modifier.clip(shape))
            .clickable(role = Role.DropdownList) {
                keys.clearFocus() // or the keyboard is back up once the list closes
                open = true
            }.semantics { contentDescription = label }
            .heightIn(min = 48.dp).padding(horizontal = 12.dp, vertical = 8.dp),
        Arrangement.spacedBy(8.dp), Alignment.CenterVertically,
    ) {
        Text(now, if (boxed) Modifier.weight(1f) else Modifier, colours.ink, style = archivo(16))
        Icon(painterResource(R.drawable.down), null, Modifier.size(20.dp), colours.quiet)
    }
    if (open) MenuSheet(label, options.map { (value, name) -> MenuAction(name, picked = value == picked) { onPick(value) } }, { open = false })
}

// Looks like a text box, for something else that a tap changes
@Composable
fun Modifier.boxed(): Modifier {
    val shape = RoundedCornerShape(8.dp)
    return fillMaxWidth().clip(shape).background(colours.inset).border(1.dp, colours.fieldEdge, shape)
}

// How many letters or digits a box takes, or a number with a decimal point
sealed interface BoxKind {
    class Words(val most: Int) : BoxKind
    class Digits(val most: Int) : BoxKind
    data object Decimal : BoxKind
    class Places(val most: Int) : BoxKind // a decimal with so many places
    data object Email : BoxKind
    data object Recovery : BoxKind // a two-factor recovery code
}

// A box with its label over it, and under it what's wrong, as the website's (Field.jsx): the mark by the label
// is a ring while it still needs something and a tick once it's right. check null: nothing to get wrong. tried: the
// form was sent, so say it at once
@Composable
fun FormBox(
    label: String, value: String, kind: BoxKind, check: Check?, modifier: Modifier = Modifier, box: Modifier = Modifier.boxMiddle(), hint: String = "",
    tried: Boolean = false, onChange: (String) -> Unit,
) = Column(modifier, Arrangement.spacedBy(8.dp)) {
    var touched by remember { mutableStateOf(false) }
    var settled by remember { mutableStateOf(false) } // they've stopped typing, or left the box
    LaunchedEffect(value) {
        settled = false
        delay(1000)
        settled = true
    }
    val wrong = check?.error?.takeIf { tried || touched && (settled || !check.wait) }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f).semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
        if (check != null) Box(Modifier.alpha(if (check.error == null && value.isEmpty()) 0f else 1f)) { FieldMark(check.error == null, wrong != null) }
    }
    // A decimal is kept with a point, and shown as the phone writes it
    val isDecimal = kind == BoxKind.Decimal || kind is BoxKind.Places
    val mark = if (isDecimal) DecimalFormatSymbols.getInstance(Words.locale).decimalSeparator.toString() else "."
    TextBox(
        value.let { if (isDecimal) it.replace(".", mark) else it }, label,
        { text ->
            when (kind) {
                is BoxKind.Words -> text.take(kind.most)
                is BoxKind.Digits -> cleanReps(text)?.takeIf { it.length <= kind.most }
                BoxKind.Decimal -> cleanWeight(text)
                BoxKind.Email -> text.take(256)
                BoxKind.Recovery -> LoginRules.cleanCode(text, true)
                is BoxKind.Places -> cleanWeight(text)?.takeIf { it.substringAfter('.', "").length <= kind.most }
            }
        },
        { text ->
            touched = true
            onChange(text)
        },
        box.fillMaxWidth(), hint,
        keyboard = when (kind) {
            is BoxKind.Words -> KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Done)
            is BoxKind.Digits -> KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done)
            BoxKind.Email -> KeyboardOptions(KeyboardCapitalization.None, autoCorrectEnabled = false, KeyboardType.Email, ImeAction.Done)
            BoxKind.Recovery -> KeyboardOptions(KeyboardCapitalization.Characters, autoCorrectEnabled = false, KeyboardType.Ascii, ImeAction.Done)
            BoxKind.Decimal, is BoxKind.Places -> KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done)
        },
        wrong = wrong != null, onFocus = { if (!it) settled = true },
    )
    if (wrong != null) WrongText(stringResource(wrong, *check!!.args.toTypedArray()))
}

@Composable
fun WrongText(text: String, size: Int = 13) =
    Text(text, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.wrong, style = archivo(size))

// A label over something that isn't a text box
@Composable
fun Labelled(@StringRes label: Int, content: @Composable ColumnScope.() -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(stringResource(label), Modifier.semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
    content()
}

// Rows in one box, inside a card or a sheet
@Composable
fun Modifier.group(): Modifier {
    val shape = RoundedCornerShape(12.dp)
    return fillMaxWidth().clip(shape).background(colours.inset).border(1.dp, colours.cardEdge, shape)
}

// A round button with an outline
@Composable
fun RoundButton(icon: Int, label: String, enabled: Boolean = true, onClick: () -> Unit) = Box(
    Modifier.size(48.dp).alpha(if (enabled) 1f else 0.35f).clip(CircleShape).border(1.dp, colours.fieldEdge, CircleShape)
        .clickable(enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label },
    Alignment.Center,
) { Icon(painterResource(icon), null, Modifier.size(22.dp), colours.ink) }

// The phone's own calendar, up to today
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateSheet(day: LocalDate, today: LocalDate, onClose: () -> Unit, go: (LocalDate) -> Unit) = FittedSheet(onClose) { close ->
    fun millis(day: LocalDate) = day.atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()
    val state = rememberDatePickerState(millis(day), yearRange = 2020..today.year, selectableDates = object : SelectableDates {
        override fun isSelectableDate(utcTimeMillis: Long) = utcTimeMillis <= millis(today)
        override fun isSelectableYear(year: Int) = year <= today.year
    })
    val picked = state.selectedDateMillis?.let { Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate() }
    LaunchedEffect(picked) { if (picked != null && picked != day) close { go(picked) } }
    DatePicker(
        state, title = null, headline = null, showModeToggle = false,
        colors = DatePickerDefaults.colors(
            containerColor = colours.card, selectedDayContainerColor = plateRed, selectedDayContentColor = Color.White, todayDateBorderColor = colours.fieldEdge,
            todayContentColor = colours.ink, selectedYearContainerColor = plateRed, selectedYearContentColor = Color.White, currentYearContentColor = colours.ink,
        ),
    )
    if (day != today) MainButton(stringResource(R.string.go_to_today), true, { close { go(today) } }, outline = true)
}
