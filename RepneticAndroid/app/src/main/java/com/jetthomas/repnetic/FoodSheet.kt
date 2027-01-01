package com.jetthomas.repnetic

import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// Adds food to a meal (search for it, type it in, or tap one from before), or changes one already logged. With onPick
// it's for a recipe: what's added goes there, and isn't logged
@Composable
fun FoodSheet(
    calories: Calories, account: Account, meal: Meal, date: String, entry: FoodEntry?, onClose: () -> Unit, onPick: ((List<Food>) -> Unit)? = null, onLogged: () -> Unit,
) {
    val settings = LocalMember.current.settings
    val listsRecipes = entry == null && onPick == null && account.plus && settings.showsRecipes
    val say = rememberSay()
    var form by remember { mutableStateOf(entry?.let { FoodForm(it.food) } ?: FoodForm()) }
    var searching by remember { mutableStateOf(false) } // the name was typed since a food was picked
    var keep by remember { mutableStateOf(false) } // Save to My foods
    val keptId = remember { "${UUID.randomUUID()}" } // the same if it's sent again
    var tried by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val phoneFull = ApiError(null, stringResource(R.string.phone_full_food))
    LaunchedEffect(calories) { if (entry == null) calories.loadShortcuts(meal) }
    LaunchedEffect(calories) { if (listsRecipes) fails(calories::loadRecipes) }

    fun add(foods: List<Food>, close: (() -> Unit) -> Unit) {
        if (onPick != null) {
            onPick(foods)
            close {}
        } else if (!calories.log(foods, meal, date)) error = phoneFull else {
            onLogged()
            close {}
        }
    }

    fun send(close: (() -> Unit) -> Unit) {
        tried = true
        error = null
        if (!form.isRight) return
        if (entry == null && !keep) return add(listOf(form.food), close)
        saving = true
        calories.launch({ error = it }) {
            try {
                if (entry != null) {
                    calories.change(entry, form.food, date)
                    onLogged()
                    close {}
                } else {
                    calories.saveMeal(listOf(form.single), keptId)
                    add(listOf(form.food), close)
                }
            } finally {
                saving = false
            }
        }
    }

    FormSheet(onClose, saving, foot = { close ->
        error?.let { WrongText(it.text(), 14) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(Modifier.weight(1f)) { MainButton(stringResource(R.string.cancel), !saving, { close {} }, outline = true) }
            val text = when {
                saving -> stringResource(R.string.saving)
                entry != null -> stringResource(R.string.save)
                form.servings > 1 -> stringResource(R.string.add_count, form.servings)
                else -> stringResource(R.string.add)
            }
            Box(Modifier.weight(1f)) { MainButton(text, !saving, { send(close) }) }
        }
    }) { close ->
        val keys = LocalFocusManager.current // read in here: the sheet is a window of its own

        // The keyboard goes down, so Add is in reach
        fun pick(food: Food, grams: Int) {
            keys.clearFocus()
            searching = false
            form = form.pick(food, grams)
        }

        Heading(if (onPick != null) stringResource(R.string.add_ingredient) else if (entry == null) stringResource(R.string.add_food_to, stringResource(meal.title)) else stringResource(R.string.edit_food), 22)
        Column(Modifier.animateContentSize(tween(200)), Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Bottom) {
                FormBox(
                    stringResource(R.string.food), form.name, BoxKind.Words(100), form.nameCheck, Modifier.weight(1f),
                    hint = if (entry == null) stringResource(R.string.search_foods) else "", tried = tried,
                ) {
                    form = form.copy(name = it)
                    searching = true
                }
                ScanButton(calories, account.plus, { pick(it, 100) }) { error = it }
            }
            if (searching) Found(calories, form, entry == null, ::pick)
        }
        if (form.grams.isNotEmpty() || form.per100 != null) {
            FormBox(stringResource(R.string.grams_eaten), form.grams, BoxKind.Digits(3), Check()) { form = form.typeGrams(it) }
        }
        if (entry == null) Servings(form) { form = form.step(it) }

        @Composable
        fun box(box: FoodForm.Box, label: Int, modifier: Modifier = Modifier) = FormBox(
            stringResource(label), form.boxes[box].orEmpty(), if (box == FoodForm.Box.Kcal) BoxKind.Digits(6) else BoxKind.Decimal, form.check(box), modifier, tried = tried,
        ) { form = form.type(it, box) }
        box(FoodForm.Box.Kcal, R.string.calories)
        // Side by side, or under each other in the largest text sizes
        val macros = listOf(FoodForm.Box.Protein to R.string.protein_g, FoodForm.Box.Carbs to R.string.carbs_g, FoodForm.Box.Fat to R.string.fat_g)
        if (LocalDensity.current.fontScale > 1.4f) macros.forEach { (box, label) -> box(box, label) }
        else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) { macros.forEach { (box, label) -> box(box, label, Modifier.weight(1f)) } }

        if (entry == null) {
            Row(Modifier.toggleable(keep, role = Role.Switch) { keep = it }.heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.save_to_mine), Modifier.weight(1f), colours.ink, style = archivo(16))
                Switch(
                    keep, null,
                    colors = SwitchDefaults.colors(Color.White, plateRed, uncheckedThumbColor = colours.quiet, uncheckedTrackColor = colours.inset, uncheckedBorderColor = colours.fieldEdge),
                )
            }
            // Each times Servings. Recipes a serving at a time: the member's own, then the ready-made ones for this meal
            val ready = if (settings.showsReadyRecipes) calories.library?.recipes.orEmpty().filter { it.meal == meal } else emptyList()
            val recipes = if (listsRecipes) calories.recipes.orEmpty() + ready else emptyList()
            if (recipes.isNotEmpty()) Rows(R.string.recipes, recipes) { recipe ->
                val serving = recipe.serving(1.0, say)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    val macros = stringResource(R.string.macros_short, grams(serving.proteinG), grams(serving.carbsG), grams(serving.fatG))
                    FoodRow(recipe.name, "${kcalFor(serving.kcal, form.servings)}   $macros", Modifier.weight(1f))
                    val addLabel = stringResource(R.string.add_serving_of, recipe.name)
                    QuietButton(stringResource(R.string.add), Modifier.semantics { contentDescription = addLabel }) { add(listOf(serving.servings(form.servings)), close) }
                }
            }
            if (calories.savedMeals.isNotEmpty()) Rows(R.string.my_foods, calories.savedMeals) { saved ->
                val kcal = kcalFor(saved.foods.total { it.kcal }, form.servings)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    FoodRow(saved.name, if (saved.foods.size == 1) kcal else stringResource(R.string.in_foods, kcal, saved.foods.size), Modifier.weight(1f))
                    val addLabel = stringResource(R.string.add_named, saved.name)
                    QuietButton(stringResource(R.string.add), Modifier.semantics { contentDescription = addLabel }) { add(saved.foods.map { it.servings(form.servings) }, close) }
                    val removeLabel = stringResource(R.string.remove_from_mine, saved.name)
                    IconButton({ calories.launch({ error = it }) { calories.removeSaved(saved) } }, Modifier.semantics { contentDescription = removeLabel }) {
                        Icon(painterResource(R.drawable.close), null, Modifier.size(20.dp), colours.quiet)
                    }
                }
            }
            val recent = calories.recent[meal].orEmpty()
            if (recent.isNotEmpty()) Rows(R.string.recent, recent) { food ->
                FoodRow(food.name, kcalFor(food.kcal, form.servings), Modifier.clickable(role = Role.Button) { add(listOf(food.servings(form.servings)), close) })
            }
        }
    }
}

@Composable
private fun kcalFor(kcal: Double, servings: Int) =
    if (servings > 1) stringResource(R.string.kcal_for, whole(kcal * servings), servings) else stringResource(R.string.kcal_count, whole(kcal))

@Composable
private fun <T> Rows(title: Int, items: List<T>, row: @Composable (T) -> Unit) = Column(Modifier.padding(top = 8.dp), Arrangement.spacedBy(12.dp)) {
    Text(stringResource(title), color = colours.ink, style = archivo(16, 700))
    Column(Modifier.group()) {
        items.forEachIndexed { i, item ->
            if (i > 0) HorizontalDivider(Modifier.padding(start = 16.dp), color = colours.cardEdge)
            row(item)
        }
    }
}

@Composable
private fun FoodRow(name: String, sub: String, modifier: Modifier = Modifier) = Column(
    modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
) {
    Text(name, color = colours.ink, style = archivo(16))
    Text(sub, color = colours.quiet, style = archivo(13))
}

// What the library has for the name typed, looked up off the main thread so a fast typist never waits for it
@Composable
private fun Found(calories: Calories, form: FoodForm, adding: Boolean, pick: (Food, Int) -> Unit) {
    val library = calories.library ?: return
    val text = form.name.withoutGrams // without the "(118 g)" a food picked before put on the end
    val found by produceState<Pair<List<FoodLibrary.Item>, Int>?>(null, text) { value = withContext(Dispatchers.Default) { library.search(text) } }
    val (foods, total) = found ?: return
    if (total > 0) Column(Modifier.group()) {
        foods.forEachIndexed { i, item ->
            if (i > 0) HorizontalDivider(Modifier.padding(start = 16.dp), color = colours.cardEdge)
            FoodRow(
                item.food.name, stringResource(R.string.kcal_in_grams, whole(item.food.forGrams(item.grams).kcal), item.grams),
                Modifier.clickable(role = Role.Button) { pick(item.food, item.grams) },
            )
        }
        if (total > foods.size) {
            HorizontalDivider(color = colours.cardEdge)
            Text(stringResource(R.string.showing_of, foods.size, whole(total)), Modifier.padding(horizontal = 16.dp, vertical = 12.dp), colours.quiet, style = archivo(13))
        }
    } else if (form.per100 == null && form.name.trim().length > 1) Column(Modifier.group().padding(16.dp), Arrangement.spacedBy(4.dp)) {
        Text(stringResource(R.string.not_found, form.name.trim()), color = colours.ink, style = archivo(16, 600))
        Text(stringResource(if (adding) R.string.not_found_add else R.string.not_found_edit), color = colours.quiet, style = archivo(13))
    }
}

@Composable
private fun Servings(form: FoodForm, step: (Int) -> Unit) = Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    val buzz = LocalHapticFeedback.current
    fun go(n: Int) {
        buzz.performHapticFeedback(HapticFeedbackType.SegmentTick)
        step(n)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.servings), Modifier.weight(1f), colours.quiet, style = archivo(14, 500))
        RoundButton(R.drawable.minus, stringResource(R.string.fewer_servings), form.servings > 1) { go(form.servings - 1) }
        Text("${form.servings}", Modifier.widthIn(min = 48.dp), colours.ink, textAlign = TextAlign.Center, style = archivo(20, 600, 75f))
        RoundButton(R.drawable.plus, stringResource(R.string.more_servings), form.servings < FoodForm.MOST_SERVINGS) { go(form.servings + 1) }
    }
    if (form.servings > 1) Text(stringResource(R.string.servings_about, form.servings), color = colours.quiet, style = archivo(13))
}

// Plus: reads a food packet's barcode and looks it up. Google's own scanner slides up and does the reading, so the
// app needs no camera permission
@Composable
private fun ScanButton(calories: Calories, plus: Boolean, pick: (Food) -> Unit, onError: (ApiError?) -> Unit) {
    val context = LocalContext.current
    val resources = LocalResources.current
    var missing by remember { mutableStateOf<String?>(null) } // a code the food database doesn't have
    var looking by remember { mutableStateOf(false) }
    var locked by remember { mutableStateOf(false) }
    val scanner = remember {
        // The barcodes on food packets
        val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_EAN_13, Barcode.FORMAT_EAN_8, Barcode.FORMAT_UPC_A, Barcode.FORMAT_UPC_E).build()
        GmsBarcodeScanning.getClient(context, options)
    }
    // Google Play downloads the scanner once. Asked for here, so it's there by the first tap
    LaunchedEffect(plus) { if (plus) ModuleInstall.getClient(context).deferredInstall(scanner) }

    fun scan() {
        onError(null)
        scanner.startScan()
            .addOnSuccessListener { found ->
                val code = found.rawValue ?: return@addOnSuccessListener
                looking = true
                calories.launch(onError) {
                    try {
                        calories.lookUp(code)?.let(pick) ?: run { missing = code }
                    } finally {
                        looking = false
                    }
                }
            }
            // INTERNAL is also what closing it with Back gives, once it has opened
            .addOnFailureListener { if ((it as? MlKitException)?.errorCode != MlKitException.INTERNAL) onError(ApiError(null, resources.getString(R.string.scan_failed))) }
    }

    val shape = RoundedCornerShape(8.dp)
    Box {
        IconButton({ if (plus) scan() else locked = true }, Modifier.size(48.dp).border(1.dp, colours.fieldEdge, shape), !looking, shape = shape) {
            Icon(painterResource(R.drawable.barcode), stringResource(if (looking) R.string.looking_up else R.string.scan_barcode), tint = if (looking || !plus) colours.quiet else colours.ink)
        }
        if (!plus) Icon(
            painterResource(R.drawable.lock), stringResource(R.string.part_of_plus_short),
            Modifier.align(Alignment.BottomEnd).offset(5.dp, 5.dp).background(colours.card, CircleShape).padding(3.dp).size(12.dp), colours.quiet,
        )
    }
    if (locked) FittedSheet({ locked = false }) { close ->
        SheetTitle(stringResource(R.string.scan_barcode))
        PlusNote(stringResource(R.string.scan_feature))
        MainButton(stringResource(R.string.done), true, { close {} }, outline = true)
    }
    missing?.let { code ->
        FittedSheet({ missing = null }) { close ->
            Heading(stringResource(R.string.no_match), 22)
            Text(stringResource(R.string.no_match_about, code), color = colours.quiet, style = archivo(15))
            MainButton(stringResource(R.string.type_it_in), true, { close {} })
            MainButton(stringResource(R.string.scan_again), true, { close(::scan) }, outline = true)
        }
    }
}
