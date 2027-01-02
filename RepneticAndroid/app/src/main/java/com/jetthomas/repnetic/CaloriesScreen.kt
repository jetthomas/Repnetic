package com.jetthomas.repnetic

import android.text.format.DateFormat
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.animateIntAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// Today's calories: what's left, the macros, then each meal. Without a target yet, the steps to set one
@Composable
fun CaloriesScreen(calories: Calories, account: Account, settings: Settings) {
    val context = LocalContext.current
    var error by remember { mutableStateOf<ApiError?>(null) }
    suspend fun load(): Boolean {
        error = try {
            calories.loadProfile()
            null
        } catch (e: ApiError) {
            e
        }
        return error.isAnswer
    }
    LaunchedEffect(calories) { untilConnected(::load) }
    LaunchedEffect(calories) { calories.loadLibrary(context) }

    if (calories.hasProfile && calories.target == null && !calories.skipsTarget) Page {
        Heading(stringResource(R.string.calories), 32)
        TargetSteps(calories, settings)
        RecipesRow()
        if (calories.profile != null) DeleteHealthData(calories)
    } else CaloriesDay(calories, account, settings, error, ::load)
}

// Loads, and again every 30 seconds until there's a connection
suspend fun untilConnected(load: suspend () -> Boolean) {
    while (!load()) delay(30_000)
}

val ApiError?.isAnswer get() = this == null || status != null

private sealed interface Open {
    data object More : Open
    data object Date : Open
    data object Target : Open
    data class Add(val meal: Meal) : Open
    data class OfMeal(val meal: Meal) : Open
    data class OfFood(val food: DayFood) : Open
    data class Edit(val entry: FoodEntry) : Open
}

private class MealNote(val meal: Meal, val text: String, val wrong: Boolean)
private class Gone(val entry: FoodEntry, val date: String)

// Grey in place of what isn't known yet, rather than a made-up 0
@Composable
private fun Modifier.known(ready: Boolean): Modifier {
    if (ready) return this
    val grey = colours.muted
    return clearAndSetSemantics {}.drawWithContent { drawRoundRect(grey, cornerRadius = CornerRadius(6.dp.toPx())) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CaloriesDay(calories: Calories, account: Account, settings: Settings, profileError: ApiError?, reload: suspend () -> Boolean) {
    val scope = rememberCoroutineScope()
    val buzz = LocalHapticFeedback.current
    val resources = LocalResources.current
    var today by remember { mutableStateOf(LocalDate.now()) }
    var past by rememberSaveable { mutableStateOf<LocalDate?>(null) } // a past day picked; null is today, which moves on by itself after midnight
    var open by remember { mutableStateOf<Open?>(null) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    var note by remember { mutableStateOf<MealNote?>(null) }
    var saving by remember { mutableStateOf<Meal?>(null) }
    var pulled by remember { mutableStateOf(false) }
    var exporting by remember { mutableStateOf(false) }
    var swiped by remember { mutableStateOf<String?>(null) } // the food dragged open
    var gone by remember { mutableStateOf<Gone?>(null) }
    val day = past ?: today
    val date = "$day"
    val foods = calories.foods(date)
    val known = calories.isLoaded(date) || foods.isNotEmpty() || error != null
    val phoneFull = stringResource(R.string.phone_full_food)
    val noPicture = stringResource(R.string.no_picture)

    suspend fun load(): Boolean {
        error = try {
            calories.load(date)
            null
        } catch (e: ApiError) {
            e
        }
        return error.isAnswer
    }
    LifecycleResumeEffect(Unit) {
        today = LocalDate.now()
        onPauseOrDispose {}
    }
    LaunchedEffect(today) {
        val now = LocalDateTime.now()
        delay(ChronoUnit.MILLIS.between(now, today.plusDays(1).atStartOfDay()) + 1000)
        today = LocalDate.now()
    }
    LaunchedEffect(date) { untilConnected(::load) }

    fun go(to: LocalDate) {
        note = null
        past = to.takeIf { it < today }
    }

    fun log(foods: List<Food>, meal: Meal) {
        if (calories.log(foods, meal, date)) {
            note = null
            buzz.performHapticFeedback(HapticFeedbackType.Confirm)
        } else note = MealNote(meal, phoneFull, true)
    }

    fun remove(entry: FoodEntry) {
        error = null
        swiped = null
        gone = null
        calories.launch({ error = it }) {
            calories.remove(entry)
            gone = Gone(entry, date) // only now: a delete that failed has put it back itself
        }
    }

    // Logged again, so it goes last in its meal
    fun undo(food: Gone) {
        gone = null
        if (!calories.log(listOf(food.entry.food), food.entry.meal, food.date)) note = MealNote(food.entry.meal, phoneFull, true)
    }

    fun saveAsMeal(meal: Meal, foods: List<Food>) {
        note = null
        saving = meal
        scope.launch {
            note = try {
                calories.saveMeal(foods)
                MealNote(meal, resources.getString(R.string.saved_to_mine), false)
            } catch (e: ApiError) {
                MealNote(meal, e.message ?: resources.getString(R.string.no_connection), true)
            } finally {
                saving = null
            }
        }
    }

    PullToRefreshBox(pulled, {
        pulled = true
        scope.launch {
            val _ = reload()
            val _ = load()
            pulled = false
        }
    }) {
        Page {
            Top(day, today, { open = Open.Date }, { open = Open.More }, ::go)
            (error ?: profileError)?.let { WrongText(it.text(), 14) }
            if (calories.isStuck) Text(stringResource(R.string.foods_waiting), color = colours.quiet, style = archivo(14))
            calories.refused?.let {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    WrongText(stringResource(R.string.food_refused, it.why ?: stringResource(R.string.went_wrong)), 14)
                    PillButton(stringResource(R.string.discard_it), calories::discardRefused)
                }
            }
            FillsOnce(TabName.Calories, known && foods.isNotEmpty()) {
                Summary(foods.map { it.food }, calories.target, known, calories.hasProfile && calories.target == null) { calories.skipTarget(false) }
            }
            calories.target?.raised?.let { Box(Modifier.panel().padding(20.dp)) { TargetNote(it) } }
            Column {
                Meal.entries.forEach { meal ->
                    val here = foods.filter { it.meal == meal }
                    val before = calories.before(date, meal)
                    MealSection(meal, here, known, saving == meal, { open = Open.OfMeal(meal) }, { open = Open.Add(meal) }, { open = Open.OfFood(it) }, swiped, { swiped = it }, ::remove) {
                        if (here.isEmpty() && before.isNotEmpty()) QuietButton(stringResource(R.string.copy_previous), Modifier.offset(x = (-12).dp)) { log(before, meal) }
                        note?.takeIf { it.meal == meal }?.let { Text(it.text, Modifier.padding(top = 4.dp), if (it.wrong) colours.wrong else colours.quiet, style = archivo(14)) }
                    }
                }
            }
            RecipesRow()
            if (calories.isLoaded(date)) SwapsCard(calories, date, foods, ::log) { error = it }
            WaterCard(calories, date, settings)
        }
        UndoBar(
            gone?.let { stringResource(R.string.food_deleted, it.entry.food.name) }, Modifier.align(Alignment.BottomCenter).padding(bottom = LocalBarSpace.current - 8.dp),
            { gone = null },
        ) { gone?.let(::undo) }
    }

    if (exporting) ExportImage("calories-$date", stringResource(R.string.calories), {
        exporting = false
        error = if (it) null else ApiError(null, noPicture)
    }) { CaloriesPicture(day, foods, calories.target) }

    val close = { open = null }
    when (val now = open) {
        null -> {}
        Open.More -> MenuSheet(dayName(day, today), listOfNotNull(
            calories.target?.let { MenuAction(stringResource(R.string.edit_target), stringResource(R.string.kcal_count, whole(it.kcal))) { open = Open.Target } }
                ?: MenuAction(stringResource(R.string.set_target)) { calories.skipTarget(false) },
            if (calories.isLoaded(date)) MenuAction(stringResource(R.string.export_image)) { exporting = true } else null,
        ), close)
        Open.Date -> DateSheet(day, today, close, ::go)
        Open.Target -> calories.profile?.let { TargetForm(calories, it, settings, close) }
        is Open.Add -> FoodSheet(calories, account, now.meal, date, null, close) { buzz.performHapticFeedback(HapticFeedbackType.Confirm) }
        is Open.Edit -> FoodSheet(calories, account, now.entry.meal, date, now.entry, close) { buzz.performHapticFeedback(HapticFeedbackType.Confirm) }
        is Open.OfMeal -> {
            val eaten = foods.filter { it.meal == now.meal }.map { it.food }
            MenuSheet(stringResource(now.meal.title), listOf(
                MenuAction(stringResource(R.string.save_as_meal)) { saveAsMeal(now.meal, eaten) },
                MenuAction(stringResource(R.string.add_food)) { open = Open.Add(now.meal) },
            ), close) { MacroFacts(eaten) }
        }
        is Open.OfFood -> MenuSheet(now.food.food.name, now.food.entry?.let { entry ->
            listOf(
                MenuAction(stringResource(R.string.edit)) { open = Open.Edit(entry) },
                MenuAction(stringResource(R.string.remove), danger = true) { remove(entry) },
            )
        }.orEmpty(), close) {
            MacroFacts(listOf(now.food.food))
            if (now.food.entry == null) Text(stringResource(R.string.food_waiting), color = colours.quiet, style = archivo(14))
        }
    }
}

// The top

private fun dayName(day: LocalDate, today: LocalDate): String =
    DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(Words.locale, if (day.year == today.year) "EEEdMMM" else "EEEdMMMy"), Words.locale).format(day)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Top(day: LocalDate, today: LocalDate, pick: () -> Unit, more: () -> Unit, go: (LocalDate) -> Unit) = FlowRow(
    Modifier.fillMaxWidth(), Arrangement.SpaceBetween, Arrangement.spacedBy(8.dp), // under each other in the largest text sizes
) {
    Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
        Text(dayName(day, today), color = colours.quiet, style = archivo(14, 500))
        Heading(stringResource(if (day == today) R.string.today else R.string.calories), 32)
    }
    Row(Modifier.align(Alignment.Bottom), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
        @Composable
        fun step(text: Int, label: Int, by: Long, enabled: Boolean) {
            val said = stringResource(label)
            Box(
                Modifier.alpha(if (enabled) 1f else 0.5f).clip(CircleShape).border(1.dp, colours.fieldEdge, CircleShape).clickable(enabled, role = Role.Button) { go(day.plusDays(by)) }
                    .clearAndSetSemantics { contentDescription = said }.heightIn(min = 48.dp).padding(horizontal = 14.dp),
                Alignment.Center,
            ) { Text(stringResource(text), color = colours.ink, style = archivo(15, 600)) }
        }
        step(R.string.prev, R.string.previous_day, -1, true)
        RoundButton(R.drawable.calendar, stringResource(R.string.pick_a_day), onClick = pick)
        step(R.string.next, R.string.next_day, 1, day != today)
        val label = stringResource(R.string.more)
        IconButton(more, Modifier.offset(x = 12.dp).semantics { contentDescription = label }) { Icon(painterResource(R.drawable.more), null, tint = colours.quiet) }
    }
}

// What's left

@Composable
private fun Summary(foods: List<Food>, target: Targets?, known: Boolean, skips: Boolean, setTarget: () -> Unit) {
    val goal = target ?: Targets(2000, 150, 200, 60)
    val ready = (target != null || skips) && known
    val eaten = foods.total { it.kcal }
    val left = goal.kcal - eaten
    val count by animateIntAsState(left.roundToInt(), tween(if (ready) 250 else 0))
    Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(16.dp), Alignment.CenterHorizontally) {
        if (skips) {
            Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) {
                CapText(1.3f) { Text(whole(eaten), Modifier.known(ready), colours.ink, style = archivo(40, 700).figures().copy(letterSpacing = (-1).sp)) }
                Text(stringResource(R.string.kcal_eaten), color = colours.quiet, style = archivo(14, 500))
            }
            PillButton(stringResource(R.string.set_target), setTarget)
        } else Box(Modifier.size(196.dp), Alignment.Center) {
            Ring(if (ready) (eaten / goal.kcal).toFloat() else 0f)
            CapText(1.3f) {
                Column(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp), Alignment.CenterHorizontally) {
                    Text(whole(abs(count)), Modifier.known(ready), colours.ink, style = archivo(40, 700).figures().copy(letterSpacing = (-1).sp))
                    Text(stringResource(if (left < 0) R.string.kcal_over else R.string.kcal_left), Modifier.known(ready), colours.quiet, style = archivo(14, 500))
                }
            }
        }
        val line = stringResource(R.string.eaten_of, whole(eaten), whole(goal.kcal))
        val bold = archivo(16, 700).toSpanStyle()
        if (!skips) Text(buildAnnotatedString {
            append(line)
            Regex("[0-9][^ ]*").findAll(line).forEach { addStyle(bold, it.range.first, it.range.last + 1) }
        }, Modifier.known(ready), colours.ink, style = archivo(16).figures())
        HorizontalDivider(Modifier.padding(top = 4.dp), color = colours.cardEdge)
        MacroMeters(foods, goal.takeIf { !skips }, ready)
    }
}

// Protein, carbs and fat side by side, against the target if there is one
@Composable
fun MacroMeters(foods: List<Food>, target: Targets?, ready: Boolean = true) = Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
    @Composable
    fun macro(name: Int, eaten: Double, goal: Int?, colour: Color) = Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(8.dp)) {
        Text(stringResource(name), color = colours.ink, maxLines = 1, style = archivo(13, 600))
        if (goal != null) Meter(if (goal == 0 || !ready) 0f else (eaten / goal).toFloat(), colour)
        CapText(1.4f) { Text(if (goal == null) stringResource(R.string.g_count, whole(eaten)) else stringResource(R.string.of_grams, whole(eaten), goal), Modifier.known(ready), colours.quiet, style = archivo(13).figures()) }
    }
    macro(R.string.protein, foods.total { it.proteinG }, target?.proteinG, colours.plates[1])
    macro(R.string.carbs, foods.total { it.carbsG }, target?.carbsG, colours.plates[2])
    macro(R.string.fat, foods.total { it.fatG }, target?.fatG, colours.plates[3])
}

// Fills clockwise from the top
@Composable
private fun Ring(part: Float) {
    val now by animateFloatAsState(min(1f, part), tween(400))
    val filled = LocalFilled.current
    val (track, ink) = colours.muted to colours.ink
    Canvas(Modifier.fillMaxSize()) {
        val line = 12.dp.toPx()
        val box = Size(size.width - line, size.height - line)
        val at = Offset(line / 2, line / 2)
        drawArc(track, 0f, 360f, false, at, box, style = Stroke(line))
        // Left out at 0, where its round end would still draw a dot
        if (now > 0) drawArc(ink, -90f, 360 * now * filled(), false, at, box, style = Stroke(line, cap = StrokeCap.Round))
    }
}

@Composable
fun Meter(part: Float, colour: Color = colours.ink) {
    val now by animateFloatAsState(part.coerceIn(0f, 1f), tween(400))
    val filled = LocalFilled.current
    Box(Modifier.fillMaxWidth().height(8.dp).clip(CircleShape).background(colours.muted)) {
        Box(Modifier.fillMaxWidth(now * filled()).fillMaxHeight().background(colour, CircleShape))
    }
}

// The meals

@Composable
private fun MealSection(
    meal: Meal, foods: List<DayFood>, known: Boolean, saving: Boolean, menu: () -> Unit, add: () -> Unit, pick: (DayFood) -> Unit,
    swiped: String?, onSwipe: (String?) -> Unit, remove: (FoodEntry) -> Unit,
    end: @Composable ColumnScope.() -> Unit,
) {
    // Out to the edges of the screen, for the red behind a food dragged away
    Column(Modifier.wide(16.dp).animateContentSize().padding(vertical = 12.dp)) {
        val title = stringResource(meal.title)
        Row(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).clickable(foods.isNotEmpty(), role = Role.Button, onClick = menu)
                    .heightIn(min = 48.dp),
                Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
            ) {
                Text(title, color = colours.ink, style = archivo(19, 700))
                Text(
                    if (saving) stringResource(R.string.saving) else stringResource(R.string.kcal_count, whole(foods.sumOf { it.food.kcal })),
                    Modifier.known(known), colours.quiet, style = archivo(14).figures(),
                )
            }
            RoundButton(R.drawable.plus, stringResource(R.string.add_food_to, title), onClick = add)
        }
        foods.forEach { food ->
            key(food.id) {
                // One still waiting to upload can't be deleted yet
                food.entry?.let { entry ->
                    SwipeToDelete(swiped == food.id, { onSwipe(if (it) food.id else null) }, { remove(entry) }) { modifier ->
                        FoodRow(food, modifier) { if (swiped == null) pick(food) else onSwipe(null) }
                    }
                } ?: FoodRow(food) { pick(food) }
            }
        }
        Column(Modifier.padding(horizontal = 16.dp), content = end)
    }
    HorizontalDivider(color = colours.cardEdge)
}

@Composable
private fun FoodRow(food: DayFood, modifier: Modifier = Modifier, onClick: () -> Unit) = Row(
    modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 8.dp),
    Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
) {
    val said = stringResource(R.string.kcal_count, whole(food.food.kcal))
    Text(food.food.name, Modifier.weight(1f), colours.ink, style = archivo(15))
    Text(whole(food.food.kcal), Modifier.semantics { contentDescription = said }, colours.quiet, style = archivo(15).figures())
}

// To the recipes, once they're switched on in Account
@Composable
private fun RecipesRow() {
    val member = LocalMember.current
    if (!member.settings.showsRecipes) return
    Column {
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { member.open(AppPage.Recipes) }.heightIn(min = 58.dp).padding(bottom = 12.dp),
            Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), Arrangement.spacedBy(2.dp)) {
                Text(stringResource(R.string.recipes), color = colours.ink, style = archivo(19, 700))
                Text(stringResource(if (member.plus) R.string.recipes_about else R.string.part_of_plus_short), color = colours.quiet, style = archivo(14))
            }
            Text(stringResource(R.string.open), Modifier.clearAndSetSemantics {}, colours.quiet, style = archivo(15, 500))
        }
        HorizontalDivider(color = colours.cardEdge)
    }
}

// Calories, protein, carbs and fat side by side, the macros in their colours. rounded: whole grams
@Composable
fun MacroFacts(foods: List<Food>, rounded: Boolean = false) = Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    fun gram(part: (Food) -> Double) = foods.total(part).let { if (rounded) whole(it) else grams(it) }

    @Composable
    fun fact(name: Int, value: String, colour: Color) = Column(Modifier.weight(1f).semantics(mergeDescendants = true) {}, Arrangement.spacedBy(4.dp)) {
        Text(stringResource(name), color = colours.quiet, maxLines = 1, style = archivo(13))
        CapText(1.2f) { Text(value, color = colour, maxLines = 1, softWrap = false, style = archivo(20, 700).figures()) }
    }
    fact(R.string.kcal, whole(foods.total { it.kcal }), colours.ink)
    fact(R.string.protein, stringResource(R.string.g_count, gram { it.proteinG }), colours.plates[1])
    fact(R.string.carbs, stringResource(R.string.g_count, gram { it.carbsG }), colours.plates[2])
    fact(R.string.fat, stringResource(R.string.g_count, gram { it.fatG }), colours.plates[3])
}

// Better swaps

// When the day has a food that's low in protein and high in fat: a swap for it, and high-protein meals to log in one tap
@Composable
private fun SwapsCard(calories: Calories, date: String, foods: List<DayFood>, log: (List<Food>, Meal) -> Unit, onError: (ApiError?) -> Unit) {
    val library = calories.library ?: return
    if (foods.none { it.food.isWorthSwapping }) return
    var loading by remember { mutableStateOf(false) }

    @Composable
    fun row(name: String, parts: List<Pair<Int?, List<Food>>>, what: String?, button: String, action: () -> Unit) {
        Column(Modifier.padding(top = 12.dp, bottom = 16.dp), Arrangement.spacedBy(8.dp)) {
            Text(name, color = colours.ink, style = archivo(16))
            parts.forEach { (label, foods) ->
                Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(12.dp)) {
                    if (label != null) Text(stringResource(label), Modifier.width(40.dp), colours.quiet, style = archivo(13))
                    Text(stringResource(R.string.kcal_count, whole(foods.total { it.kcal })), color = colours.ink, style = archivo(13, 600))
                    Text(stringResource(R.string.g_protein, grams(foods.total { it.proteinG })), color = colours.quiet, style = archivo(13))
                    Text(stringResource(R.string.g_fat, grams(foods.total { it.fatG })), color = colours.quiet, style = archivo(13))
                }
            }
            if (what != null) Text(what, color = colours.quiet, style = archivo(13))
            PillButton(button, action, enabled = !loading)
        }
        HorizontalDivider(color = colours.cardEdge)
    }

    Column(Modifier.panel().padding(20.dp)) {
        Heading(stringResource(R.string.better_swaps), 22)
        Text(stringResource(R.string.better_swaps_about), Modifier.padding(top = 4.dp), colours.quiet, style = archivo(14))
        foods.forEach { food ->
            val entry = food.entry ?: return@forEach
            val swap = library.instead(food.food) ?: return@forEach
            row(stringResource(R.string.swap_to, entry.name, swap.name), listOf(R.string.from to listOf(entry.food), R.string.to to listOf(swap)), null, stringResource(R.string.swap)) {
                loading = true
                onError(null)
                calories.launch(onError) {
                    try {
                        calories.change(entry, swap, date)
                    } finally {
                        loading = false
                    }
                }
            }
        }
        Text(stringResource(R.string.meal_ideas), Modifier.padding(top = 20.dp), colours.ink, style = archivo(16, 700))
        library.ideas.forEach { idea ->
            row(idea.name, listOf(null to idea.foods), idea.foods.joinToString { it.name }, stringResource(R.string.add_to, stringResource(idea.meal.title).lowercase())) {
                log(idea.foods, idea.meal)
            }
        }
    }
}

// Water

// The day's water against the goal set in Account: a glass, a bottle or a typed amount to add, and − to take the
// last one added back off
@Composable
private fun WaterCard(calories: Calories, date: String, settings: Settings) {
    val unit = WaterUnit.of(settings.unit)
    val goal = settings.water
    val ml = calories.water(date)
    val buzz = LocalHapticFeedback.current
    var last by rememberSaveable { mutableStateOf<Int?>(null) }
    var typing by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    LaunchedEffect(date) {
        untilConnected {
            error = try {
                calories.loadWater(date)
                null
            } catch (e: ApiError) {
                e
            }
            error.isAnswer
        }
    }

    fun add(amount: Int) {
        if (amount > 0) last = amount
        error = null
        buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
        calories.launch({ error = it }) { calories.addWater(amount, date) }
    }

    val shown by animateIntAsState(ml?.let(unit::fromMl) ?: 0, tween(if (ml == null) 0 else 250))
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(stringResource(R.string.water), color = colours.ink, style = archivo(19, 700))
            Text(stringResource(R.string.water_of, if (ml == null) "–" else whole(shown), unit.text(goal)), color = colours.quiet, style = archivo(14).figures())
        }
        Meter((ml ?: 0) / goal.toFloat())
        Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
            unit.amounts.forEach { amount -> WaterButton("+${unit.text(amount)}", null, ml != null) { add(amount) } }
            val off = last ?: unit.amounts[0]
            WaterButton("−${unit.text(off)}", stringResource(R.string.take_off, unit.text(off)), (ml ?: 0) > 0) { add(-off) }
        }
        QuietButton(stringResource(R.string.another_amount), Modifier.offset(x = (-12).dp), ml != null) { typing = true }
        error?.let { WrongText(it.text(), 14) }
    }
    if (typing) AmountSheet(unit, { typing = false }, ::add)
}

@Composable
private fun RowScope.WaterButton(text: String, spoken: String?, enabled: Boolean, onClick: () -> Unit) = TextButton(
    onClick, Modifier.weight(1f).heightIn(min = 48.dp).alpha(if (enabled) 1f else 0.5f).border(1.dp, colours.fieldEdge, CircleShape)
        .semantics { if (spoken != null) contentDescription = spoken },
    enabled, colors = ButtonDefaults.textButtonColors(contentColor = colours.ink, disabledContentColor = colours.ink), contentPadding = PaddingValues(horizontal = 4.dp),
) { CapText(1.2f) { Text(text, maxLines = 1, style = archivo(15, 600)) } }

// One number to type, in a sheet over the keyboard
@Composable
private fun AmountSheet(unit: WaterUnit, onClose: () -> Unit, add: (Int) -> Unit) = FittedSheet(onClose) { close ->
    var typed by remember { mutableStateOf("") }
    val most = 2000 // ml at once: a big bottle
    val range = 1.0..unit.fromMl(most).toDouble()
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    FormBox(
        stringResource(R.string.other_amount, unit.name), typed, BoxKind.Digits(4), checkNumber(typed, range, R.string.amount_wrong, unit.text(most)),
        box = Modifier.focusRequester(focus),
    ) { typed = it }
    MainButton(stringResource(R.string.add), (typed.toDoubleOrNull() ?: 0.0) in range, { close { add(unit.toMl(typed.toInt())) } })
}

// Water is stored in ml; members who weigh in lb see fl oz
enum class WaterUnit(val amounts: List<Int>) { // a glass and a bottle
    ml(listOf(250, 500)), oz(listOf(237, 473));

    fun fromMl(ml: Int) = if (this == oz) (ml / 29.5735).roundToInt() else ml
    fun toMl(amount: Int) = if (this == oz) (amount * 29.5735).roundToInt() else amount
    fun text(ml: Int) = "${whole(fromMl(ml))} $name"

    companion object {
        fun of(weight: WeightUnit) = if (weight == WeightUnit.lb) oz else ml
    }
}
