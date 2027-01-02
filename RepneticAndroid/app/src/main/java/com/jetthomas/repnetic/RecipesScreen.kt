package com.jetthomas.repnetic

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.hideFromAccessibility
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlinx.coroutines.launch

private sealed interface OpenRecipe {
    class Read(val recipe: Recipe) : OpenRecipe
    class Edit(val recipe: Recipe?) : OpenRecipe // null: a new one
}

// The member's own recipes and high-protein ready-made ones, each logged a serving at a time as one food (Plus)
@Composable
fun RecipesScreen(back: () -> Unit) {
    val member = LocalMember.current
    val calories = member.calories
    val context = LocalContext.current
    val resources = LocalResources.current
    val buzz = LocalHapticFeedback.current
    var showsReady by remember { mutableStateOf(member.settings.showsReadyRecipes) }
    var open by remember { mutableStateOf<OpenRecipe?>(null) }
    var note by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<ApiError?>(null) }
    suspend fun load() {
        if (!member.plus) return
        error = try {
            calories.loadRecipes()
            null
        } catch (e: ApiError) {
            e
        }
    }
    LaunchedEffect(calories) { calories.loadLibrary(context) }
    LaunchedEffect(calories) { load() }
    fun show(what: OpenRecipe) {
        note = ""
        open = what
    }

    RefreshPage(::load) {
        BackTitle(R.string.back_to_calories, R.string.recipes, back)
        if (note.isNotEmpty()) Text(note, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, colours.ink, style = archivo(15))
        if (member.plus) Column(Modifier.hero().padding(start = 20.dp, top = 20.dp, end = 20.dp, bottom = 8.dp)) {
            Row(Modifier.padding(bottom = 14.dp), Arrangement.spacedBy(12.dp)) {
                Box(Modifier.weight(1f)) { SheetTitle(stringResource(R.string.my_recipes), stringResource(R.string.my_recipes_about)) }
                PillButton(stringResource(R.string.new_recipe), { show(OpenRecipe.Edit(null)) })
            }
            val mine = calories.recipes
            error?.let { Lined { WrongText(it.text(), 14) } }
            mine.orEmpty().forEach { RecipeRow(it) { show(OpenRecipe.Read(it)) } }
            if (error == null) {
                if (mine == null) RecipesWaiting(150, 190)
                else if (mine.isEmpty()) Lined { Text(stringResource(R.string.my_recipes_none), color = colours.quiet, style = archivo(14)) }
            }
        }
        Column(Modifier.panel().padding(20.dp), Arrangement.spacedBy(6.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Heading(stringResource(R.string.ready_recipes), 22, Modifier.weight(1f))
                if (member.plus) {
                    val label = stringResource(R.string.show_ready)
                    Text(stringResource(R.string.show), Modifier.semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
                    RedSwitch(showsReady, Modifier.semantics { contentDescription = label }) {
                        showsReady = it
                        member.settings.showsReadyRecipes = it
                    }
                }
            }
            if (!member.plus) PlusNote(stringResource(R.string.recipes))
            else if (!showsReady) Text(stringResource(R.string.ready_recipes_hidden), color = colours.quiet, style = archivo(14))
            else {
                Text(stringResource(R.string.ready_recipes_about), color = colours.quiet, style = archivo(14))
                val ready = calories.library?.recipes
                if (ready == null) RecipesWaiting(130, 210, 170, 150)
                else ready.groupBy { it.meal ?: Meal.Snacks }.toSortedMap().forEach { (meal, list) ->
                    Column(Modifier.padding(top = 14.dp)) {
                        Text(stringResource(meal.title), Modifier.padding(bottom = 6.dp).semantics { heading() }, colours.ink, style = archivo(16, 700))
                        list.forEach { RecipeRow(it) { show(OpenRecipe.Read(it)) } }
                    }
                }
            }
        }
    }
    val close = { open = null }
    when (val now = open) {
        null -> {}
        is OpenRecipe.Read -> RecipeSheet(now.recipe, close, { open = OpenRecipe.Edit(now.recipe) }) {
            buzz.performHapticFeedback(HapticFeedbackType.Confirm)
            note = it
        }
        is OpenRecipe.Edit -> RecipeEditor(now.recipe, close, { note = it }) { gone ->
            // Gone at once, and back if it couldn't be
            error = null
            note = resources.getString(R.string.recipe_deleted, gone.name)
            calories.launch({
                note = ""
                error = it
            }) { calories.remove(gone) }
        }
    }
}

@Composable
private fun Lined(content: @Composable () -> Unit) {
    HorizontalDivider(color = colours.cardEdge)
    Box(Modifier.padding(top = 14.dp, bottom = 12.dp)) { content() }
}

@Composable
private fun RecipeRow(recipe: Recipe, open: () -> Unit) {
    val say = rememberSay()
    HorizontalDivider(color = colours.cardEdge)
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = open).heightIn(min = 56.dp).padding(vertical = 10.dp), Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
    ) {
        Text(recipe.name, Modifier.weight(1f), colours.ink, style = archivo(16))
        Text(stringResource(R.string.kcal_count, whole(recipe.serving(1.0, say).kcal)), color = colours.quiet, maxLines = 1, style = archivo(15).figures())
    }
}

@Composable
private fun RecipesWaiting(vararg widths: Int) {
    val loading = stringResource(R.string.loading)
    Column(Modifier.clearAndSetSemantics { contentDescription = loading }) {
        for (width in widths) {
            HorizontalDivider(color = colours.cardEdge)
            Row(Modifier.fillMaxWidth().height(56.dp), Arrangement.SpaceBetween, Alignment.CenterVertically) {
                Grey(16.dp, Modifier.width(width.dp))
                Grey(16.dp, Modifier.width(58.dp))
            }
        }
    }
}

// What goes in one and how to make it, and how much of it was eaten
@Composable
private fun RecipeSheet(recipe: Recipe, onClose: () -> Unit, edit: () -> Unit, logged: (String) -> Unit) {
    val calories = LocalMember.current.calories
    val say = rememberSay()
    var meal by rememberSaveable { mutableStateOf(recipe.meal ?: Meal.now()) } // the member's own have none
    var eaten by rememberSaveable { mutableStateOf("1") }
    var phoneFull by remember { mutableStateOf(false) }
    val check = recipe.check(eaten)
    val mealName = stringResource(meal.title).lowercase()
    FormSheet(onClose, false, foot = { close ->
        // Up to 2 places, so the food's name ("… (1.25 servings)") stays inside the API's 100
        @Composable
        fun servings(modifier: Modifier) = FormBox(stringResource(R.string.servings_eaten), eaten, BoxKind.Places(2), check, modifier, Modifier.boxMiddle()) { eaten = it }

        @Composable
        fun meals(modifier: Modifier) = Column(modifier, Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.meal), Modifier.semantics { hideFromAccessibility() }, colours.quiet, style = archivo(14, 500))
            Box(Modifier.boxMiddle()) { PickButton(stringResource(R.string.meal), Meal.entries.map { it to stringResource(it.title) }, meal, boxed = true) { meal = it } }
        }
        // Side by side, or under each other in the largest text sizes
        if (LocalDensity.current.fontScale > 1.4f) {
            meals(Modifier)
            servings(Modifier)
        } else Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            meals(Modifier.weight(1f).alignBoxes(this))
            servings(Modifier.weight(1f).alignBoxes(this))
        }
        if (phoneFull) WrongText(stringResource(R.string.phone_full_food), 14)
        Box(Modifier.padding(top = 4.dp)) {
            SideBySide({ MainButton(stringResource(if (recipe.id == null) R.string.copy_and_edit else R.string.edit), true, { close(edit) }, outline = true) }) {
                MainButton(stringResource(R.string.log_to_today), check.error == null, {
                    val food = recipe.serving(eaten.toDouble(), say)
                    if (calories.log(listOf(food), meal, "${LocalDate.now()}")) {
                        logged(say(R.string.recipe_logged, arrayOf(food.name, mealName)))
                        close {}
                    } else phoneFull = true
                })
            }
        }
    }) {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Heading(recipe.name, 28)
            Text(if (recipe.servings == 1) stringResource(R.string.makes_one) else stringResource(R.string.makes_many, recipe.servings), color = colours.quiet, style = archivo(14))
        }
        MacroFacts(listOf(recipe.serving(1.0, say)), rounded = true)
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.ingredients), Modifier.semantics { heading() }, colours.ink, style = archivo(16, 700))
            Column(Modifier.group()) {
                recipe.foods.forEachIndexed { i, food ->
                    val bare = food.name.withoutGrams
                    if (i > 0) HorizontalDivider(Modifier.padding(start = 16.dp), color = colours.cardEdge)
                    Row(
                        Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.heightIn(min = 46.dp).padding(horizontal = 16.dp, vertical = 6.dp),
                        Arrangement.spacedBy(16.dp), Alignment.CenterVertically,
                    ) {
                        Text(bare, Modifier.weight(1f), colours.ink, style = archivo(16))
                        Text(food.name.removePrefix(bare).trim(' ', '(', ')'), color = colours.quiet, style = archivo(15).figures())
                    }
                }
            }
        }
        if (recipe.steps.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.method), Modifier.semantics { heading() }, colours.ink, style = archivo(16, 700))
            recipe.steps.forEachIndexed { i, step ->
                Row(Modifier.semantics(mergeDescendants = true) {}, Arrangement.spacedBy(12.dp)) {
                    Text("${i + 1}", Modifier.widthIn(min = 16.dp), colours.ink, style = archivo(15, 700))
                    Text(step, color = colours.ink, style = archivo(15))
                }
            }
        }
    }
}

// Makes a recipe, changes one of the member's own, or copies a ready-made one to change
@Composable
private fun RecipeEditor(recipe: Recipe?, onClose: () -> Unit, done: (String) -> Unit, delete: (Recipe) -> Unit) {
    val member = LocalMember.current
    val calories = member.calories
    val say = rememberSay()
    val began = remember { recipe?.let { RecipeDraft(it) } ?: RecipeDraft() }
    var draft by remember { mutableStateOf(began) }
    var tried by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var asking by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<ApiError?>(null) }
    val isMine = recipe?.id != null

    // Locked once it's changed: a swipe down would lose what's typed
    FormSheet(onClose, saving || draft != began, foot = { close ->
        error?.let { WrongText(it.text(), 14) }
        SideBySide({ MainButton(stringResource(R.string.cancel), !saving, { close {} }, outline = true) }) {
            MainButton(stringResource(if (saving) R.string.saving else if (isMine) R.string.save_changes else R.string.save_recipe), !saving, {
                tried = true
                error = null
                if (draft.isRight) {
                    saving = true
                    calories.launch({ error = it }) {
                        try {
                            calories.saveRecipe(draft, recipe?.id)
                            done(say(if (isMine) R.string.recipe_saved else R.string.recipe_new_saved, emptyArray()))
                            close {}
                        } finally {
                            saving = false
                        }
                    }
                }
            })
        }
    }) { close ->
        SheetTitle(stringResource(if (isMine) R.string.edit_recipe else R.string.new_recipe))
        // 80, so a logged serving's " (1.5 servings)" still fits a food's 100
        FormBox(stringResource(R.string.name), draft.name, BoxKind.Words(80), draft.nameCheck, hint = stringResource(R.string.recipe_hint), tried = tried) { draft = draft.copy(name = it) }
        FormBox(stringResource(R.string.servings_it_makes), draft.servings, BoxKind.Digits(2), draft.servingsCheck, tried = tried) { draft = draft.copy(servings = it) }
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.ingredients), Modifier.semantics { heading() }, colours.ink, style = archivo(16, 700))
            if (draft.foods.isNotEmpty()) Column(Modifier.group()) {
                draft.foods.forEachIndexed { i, food ->
                    if (i > 0) HorizontalDivider(Modifier.padding(start = 16.dp), color = colours.cardEdge)
                    Row(Modifier.padding(start = 16.dp, top = 4.dp, bottom = 4.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
                        Text(food.name, Modifier.weight(1f), colours.ink, style = archivo(16))
                        Text(stringResource(R.string.kcal_count, whole(food.kcal)), color = colours.quiet, maxLines = 1, style = archivo(15).figures())
                        val label = stringResource(R.string.remove_ingredient, food.name)
                        IconButton({ draft = draft.copy(foods = draft.foods.filterIndexed { j, _ -> j != i }) }, Modifier.semantics { contentDescription = label }) {
                            Icon(painterResource(R.drawable.close), null, Modifier.size(20.dp), colours.quiet)
                        }
                    }
                }
            } else if (tried) WrongText(stringResource(R.string.ingredient_missing))
            MainButton(stringResource(R.string.add_ingredient), true, { picking = true }, outline = true)
        }
        if (draft.foods.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(stringResource(R.string.a_serving), color = colours.quiet, style = archivo(14, 500))
            MacroFacts(listOf(draft.asRecipe.serving(1.0, say)), rounded = true)
        }
        Labelled(R.string.method) {
            TextBox(
                draft.method, stringResource(R.string.method), { it.take(2000) }, { draft = draft.copy(method = it) }, Modifier.fillMaxWidth(), stringResource(R.string.method_hint),
                keyboard = KeyboardOptions(KeyboardCapitalization.Sentences), lines = 6,
            )
        }
        if (isMine) RedButton(stringResource(R.string.delete_recipe), Modifier.offset(x = (-12).dp), !saving) { asking = true }
        if (picking) FoodSheet(calories, member.account, Meal.now(), "", null, { picking = false }, { draft = draft.copy(foods = draft.foods + it) }) {}
        if (asking && recipe != null) Confirm(stringResource(R.string.delete_recipe_title, recipe.name), stringResource(R.string.delete_recipe_body), stringResource(R.string.delete), {
            delete(recipe)
            close {}
        }) { asking = false }
    }
}
