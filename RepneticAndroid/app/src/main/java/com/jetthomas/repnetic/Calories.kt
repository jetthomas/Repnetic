package com.jetthomas.repnetic

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalDate
import java.util.UUID
import kotlin.math.max
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

@Serializable
data class FoodEntry(
    val id: Int, val meal: Meal, val name: String, @Serializable(WholeNumber::class) val kcal: Double,
    val proteinG: Double, val carbsG: Double, val fatG: Double,
) {
    val food get() = Food(name, kcal, proteinG, carbsG, fatG)
    fun with(food: Food) = FoodEntry(id, meal, food.name, food.kcal, food.proteinG, food.carbsG, food.fatG)
}

@Serializable
data class SavedMeal(val id: Int, val name: String, val foods: List<Food>)

// Foods logged to a meal that haven't reached the server
@Serializable
data class WaitingFoods(val foods: Body, override val refused: Boolean = false, val why: String? = null) : Queued<WaitingFoods> {
    @Serializable
    data class Body(val date: String, val meal: Meal, val foods: List<Food>, val clientId: String = UUID.randomUUID().toString())

    override val body get() = json.encodeToString(foods)
    override val clientId get() = foods.clientId
    override fun refused(why: String?) = copy(refused = true, why = why)
}

// A food on the day's list. entry null: still on its way to the server
data class DayFood(val id: String, val meal: Meal, val food: Food, val entry: FoodEntry? = null)

// One member's calories: the target, the days, the water, and the foods waiting to upload. What was last
// loaded is kept on the phone, so the page opens with no signal, and a food logged then goes up later.
// scope: outlives the screens, so a save goes on when its sheet closes. call: as Workouts'
class Calories(
    val scope: CoroutineScope,
    private val kept: Kept,
    private val userId: String,
    private val call: suspend (String, String, String?, Int) -> String,
) {
    @Serializable
    private data class LoadedDay(val date: String, val entries: List<FoodEntry>, val before: List<FoodEntry>)
    @Serializable
    private data class Water(val date: String, val ml: Int)
    @Serializable
    private data class KeptProfile(val profile: Profile?)
    @Serializable
    private data class NewMeal(val name: String, val foods: List<Food>, val clientId: String)
    @Serializable
    private data class NewWater(val date: String, val ml: Int, val clientId: String)

    private val known = kept.read<KeptProfile>("health-$userId")
    var profile by mutableStateOf(known?.profile) // null: nothing saved yet
        private set
    var hasProfile by mutableStateOf(known != null) // whether the above is known
        private set
    var skipsTarget by mutableStateOf(kept.read<Boolean>("skips-target-$userId") == true) // they log food without one. Kept on this phone only
        private set
    var savedMeals by mutableStateOf(kept.read<List<SavedMeal>>("meals-$userId").orEmpty())
        private set
    var recent by mutableStateOf(kept.read<Map<Meal, List<Food>>>("recent-foods-$userId").orEmpty())
        private set
    var recipes by mutableStateOf<List<Recipe>?>(null) // the member's own, with Plus
        private set
    var library by mutableStateOf<FoodLibrary?>(null)
        private set
    private var day by mutableStateOf(kept.read<LoadedDay>("day-$userId"))
    private var delivered by mutableStateOf(emptyList<WaitingFoods>()) // on the server, but not in `day` yet
    private var wanted: String? = null // the day last asked for, so a slow answer about another can't replace it
    private var water by mutableStateOf<Water?>(null)

    private val outbox = Outbox(
        scope, kept.read<List<WaitingFoods>>("foods-$userId").orEmpty(), { kept.write("foods-$userId", it) }, "/me/food/many", call,
        onSent = { delivered = delivered + it },
    ) {
        try {
            (wanted ?: day?.date)?.let { load(it) }
        } catch (_: ApiError) {
            // It loads again when the page is next opened
        }
    }

    // Water saves wait their turn. A day's round goes up when one of its saves fails, which drops the taps queued behind it
    private val waterTurn = Mutex()
    private val waterRound = mutableMapOf<String, Int>()
    private var waterTaps = 0

    private suspend inline fun <reified T> get(path: String): T = readAnswer(call("GET", path, null, 20_000))

    // For a shortcut the page works without
    private suspend inline fun <reified T> maybe(path: String): T? = try {
        get<T>(path)
    } catch (_: ApiError) {
        null
    }

    // The target

    val target get() = profile?.let { Targets.of(it) }

    fun skipTarget(skips: Boolean) {
        skipsTarget = skips
        kept.write("skips-target-$userId", skips)
    }

    suspend fun loadProfile() {
        profile = get<Profile?>("/me/health")
        hasProfile = true
        kept.write("health-$userId", KeptProfile(profile))
    }

    // was: the profile the form opened with. weighedIn: the weight was typed, so it's today's weigh-in
    suspend fun save(answers: Profile, was: Profile?, weighedIn: Boolean) {
        val body = json.encodeToJsonElement(answers).jsonObject + ("was" to json.encodeToJsonElement(was?.was ?: Profile.Was())) +
            if (weighedIn) mapOf("today" to JsonPrimitive("${LocalDate.now()}")) else emptyMap()
        val _ = call("PUT", "/me/health", JsonObject(body).toString(), 20_000)
        loadProfile()
    }

    // The first time. Targets their PT set in the meantime stay, and the member's answers go in beside them
    suspend fun saveFirst(answers: Profile, was: Profile?, weighedIn: Boolean) = try {
        save(answers, was, weighedIn)
    } catch (e: ApiError) {
        if (e.status != 409) throw e
        loadProfile()
        save(profile?.let(answers::withTargetsOf) ?: answers, profile, weighedIn)
    }

    // The answers, the weights, the measurements, the water, the saved meals and every food
    suspend fun deleteHealthData() {
        val _ = call("DELETE", "/me/health", null, 20_000)
        profile = null
        day = null
        water = null
        delivered = emptyList()
        savedMeals = emptyList()
        recent = emptyMap()
        for (name in listOf("health", "day", "meals", "recent-foods")) kept.remove("$name-$userId")
        outbox.items.forEach(outbox::drop)
    }

    // The day

    // The day before too, for Copy previous day. That's only a shortcut, so the day loads without it
    suspend fun load(date: String) {
        wanted = date
        val before = delivered
        val loaded = coroutineScope {
            val previous = async { maybe<List<FoodEntry>>("/me/food?date=${LocalDate.parse(date).minusDays(1)}") }
            LoadedDay(date, get("/me/food?date=$date"), previous.await().orEmpty())
        }
        if (wanted != date) return
        day = loaded
        delivered = delivered - before.toSet()
        if (date == "${LocalDate.now()}") kept.write("day-$userId", loaded)
    }

    fun isLoaded(date: String) = day?.date == date

    // The server's foods, then those on their way
    fun foods(date: String): List<DayFood> {
        val logged = day?.takeIf { it.date == date }?.entries.orEmpty().map { DayFood("${it.id}", it.meal, it.food, it) }
        val coming = (delivered + outbox.waiting).filter { it.foods.date == date }.flatMap { item ->
            item.foods.foods.mapIndexed { i, food -> DayFood("${item.clientId}-$i", item.foods.meal, food) }
        }
        return logged + coming
    }

    fun before(date: String, meal: Meal) = day?.takeIf { it.date == date }?.before.orEmpty().filter { it.meal == meal }.map { it.food }

    // On screen at once, and on this phone until the server has it. False when the phone is full
    fun log(foods: List<Food>, meal: Meal, date: String): Boolean {
        if (!outbox.add(WaitingFoods(WaitingFoods.Body(date, meal, foods)))) return false
        outbox.send()
        return true
    }

    fun send() = outbox.send()

    val isStuck get() = outbox.isStuck && outbox.waiting.isNotEmpty()
    val refused get() = outbox.refused
    fun discardRefused() {
        refused?.let(outbox::drop)
    }

    suspend fun change(entry: FoodEntry, food: Food, date: String) {
        val body = json.encodeToJsonElement(food).jsonObject + ("date" to JsonPrimitive(date)) + ("meal" to json.encodeToJsonElement(entry.meal))
        val _ = call("PUT", "/me/food/${entry.id}", JsonObject(body).toString(), 20_000)
        day = day?.let { now -> now.copy(entries = now.entries.map { if (it.id == entry.id) it.with(food) else it }) }
    }

    // Gone at once; back where it was if the delete fails
    suspend fun remove(entry: FoodEntry) {
        val date = day?.date
        val at = day?.entries.orEmpty().indexOfFirst { it.id == entry.id }
        if (at < 0) return
        day = day?.let { now -> now.copy(entries = now.entries.filter { it.id != entry.id }) }
        try {
            val _ = call("DELETE", "/me/food/${entry.id}", null, 20_000)
        } catch (e: ApiError) {
            day = day?.let { now ->
                if (now.date != date || now.entries.any { it.id == entry.id }) now else now.copy(entries = now.entries.putBack(at, entry))
            }
            throw e
        }
    }

    // Shortcuts in the food sheet, which works without them

    suspend fun loadShortcuts(meal: Meal) = coroutineScope {
        val meals = async { maybe<List<SavedMeal>>("/me/meals") }
        val foods = async { maybe<List<Food>>("/me/food/recent?meal=${meal.name.lowercase()}") }
        meals.await()?.let {
            savedMeals = it
            kept.write("meals-$userId", it)
        }
        foods.await()?.let {
            recent = recent + (meal to it)
            kept.write("recent-foods-$userId", recent)
        }
        Unit
    }

    suspend fun loadLibrary(context: Context) {
        if (library?.language != Words.language) library = withContext(Dispatchers.Default) { FoodLibrary.read(context) }
    }

    // id: the same again when it's a second try
    suspend fun saveMeal(foods: List<Food>, id: String = "${UUID.randomUUID()}") {
        val _ = call("POST", "/me/meals", json.encodeToString(NewMeal(foods.mealName, foods, id)), 20_000)
    }

    suspend fun removeSaved(meal: SavedMeal) {
        val at = savedMeals.indexOf(meal)
        if (at < 0) return
        savedMeals = savedMeals - meal
        try {
            val _ = call("DELETE", "/me/meals/${meal.id}", null, 20_000)
            kept.write("meals-$userId", savedMeals)
        } catch (e: ApiError) {
            if (savedMeals.none { it.id == meal.id }) savedMeals = savedMeals.putBack(at, meal)
            throw e
        }
    }

    // Per 100 g; null: the food database doesn't have it. Plus only
    suspend fun lookUp(barcode: String): Food? = try {
        get<Food>("/food/barcode/$barcode")
    } catch (e: ApiError) {
        if (e.status == 404) null else throw e
    }

    // Recipes

    suspend fun loadRecipes() {
        recipes = get<List<Recipe>>("/me/recipes")
    }

    // id null: a new one
    suspend fun saveRecipe(recipe: RecipeDraft, id: Int?) {
        val _ = call(if (id == null) "POST" else "PUT", if (id == null) "/me/recipes" else "/me/recipes/$id", json.encodeToString(recipe.sent), 20_000)
        recipes = null // so a tap can't open one as it was before the change
        val _ = fails(::loadRecipes)
    }

    // Gone at once; back in its place if the delete fails
    suspend fun remove(recipe: Recipe) {
        val before = recipes
        recipes = before?.filter { it.id != recipe.id }
        try {
            val _ = call("DELETE", "/me/recipes/${recipe.id}", null, 20_000)
        } catch (e: ApiError) {
            recipes = before
            throw e
        }
    }

    // Water

    fun water(date: String) = water?.takeIf { it.date == date }?.ml

    suspend fun loadWater(date: String) {
        val taps = waterTaps
        val loaded = get<Water>("/me/water?date=$date")
        if (taps == waterTaps) water = loaded // a tap since is newer than this
    }

    // Shown at once, and the change (not the new total, which would undo another device's) saved after the taps
    // before it. If a save fails, the total goes back to what it was before that tap
    suspend fun addWater(ml: Int, date: String) {
        val before = water(date) ?: return
        water = Water(date, max(0, before + ml))
        val tap = ++waterTaps
        val round = waterRound[date] ?: 0
        waterTurn.withLock {
            if (round != (waterRound[date] ?: 0)) return
            try {
                val saved = readAnswer<Water>(call("POST", "/me/water", json.encodeToString(NewWater(date, ml, "${UUID.randomUUID()}")), 20_000))
                if (tap == waterTaps && water?.date == date) water = saved // the server's, once no tap is waiting that it doesn't count
            } catch (e: ApiError) {
                waterRound[date] = round + 1
                if (water?.date == date) water = Water(date, before)
                throw e
            }
        }
    }

    fun launch(onError: (ApiError) -> Unit, work: suspend () -> Unit) {
        scope.launch {
            try {
                work()
            } catch (e: ApiError) {
                onError(e)
            }
        }
    }
}
