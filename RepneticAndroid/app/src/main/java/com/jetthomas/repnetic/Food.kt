package com.jetthomas.repnetic

import android.content.Context
import androidx.annotation.StringRes
import androidx.compose.foundation.layout.size
import androidx.compose.ui.semantics.error
import java.text.NumberFormat
import java.time.LocalTime
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonPrimitive

// Food and its working-out: the website's rules (gym-web/src: meals.js, commonFoods.js, swaps.js and
// FoodSheet.jsx), checked against it by CaloriesTest.kt

@Serializable
enum class Meal(@param:StringRes val title: Int) {
    @SerialName("breakfast") Breakfast(R.string.breakfast),
    @SerialName("lunch") Lunch(R.string.lunch),
    @SerialName("dinner") Dinner(R.string.dinner),
    @SerialName("snacks") Snacks(R.string.snacks);

    companion object {
        // The one it's most likely time for
        fun now(hour: Int = LocalTime.now().hour) = if (hour < 11) Breakfast else if (hour < 16) Lunch else if (hour < 21) Dinner else Snacks
    }
}

// The API takes whole calories, and refuses 450.0
object WholeNumber : KSerializer<Double> {
    override val descriptor = PrimitiveSerialDescriptor("WholeNumber", PrimitiveKind.LONG)
    override fun serialize(encoder: Encoder, value: Double) = encoder.encodeLong(value.roundToLong())
    override fun deserialize(decoder: Decoder) = decoder.decodeDouble()
}

@Serializable
data class Food(
    val name: String, @Serializable(WholeNumber::class) val kcal: Double, val proteinG: Double, val carbsG: Double, val fatG: Double,
) {
    // This food per 100 g, as `grams` of it: "Oats (100 g)" -> "Oats (40 g)". typed: the name in the box,
    // which keeps anything the member typed
    fun forGrams(grams: Int, typed: String? = null): Food {
        fun part(n: Double) = round(n * grams / 100)
        return Food("${(typed ?: name).withoutGrams} ($grams g)", part(kcal), part(proteinG), part(carbsG), part(fatG))
    }

    // n servings as one entry with the totals
    fun servings(n: Int): Food {
        if (n <= 1) return this
        fun grams(g: Double) = round(g * n * 100) / 100
        return Food(name.times(n), round(kcal * n), grams(proteinG), grams(carbsG), grams(fatG))
    }

    // Low in protein and high in fat, in an entry big enough to matter
    val isWorthSwapping get() = kcal >= 100 && 4 * proteinG / kcal < 0.3 && 9 * fatG / kcal > 0.5
}

// A half goes up, as the website's Math.round has it
private fun round(n: Double) = floor(n + 0.5)

val String.withoutGrams get() = replace(Regex(" \\([0-9]+ g\\)$"), "")

// "Banana" -> "Banana × 2", and "Banana × 2" -> "Banana × 4", cut to the API's 100 characters
fun String.times(n: Int): String {
    if (n <= 1) return this
    val had = Regex("(.*) × ([0-9]+)").matchEntire(this)?.destructured
    val suffix = " × ${(had?.component2()?.toIntOrNull() ?: 1) * n}"
    return (had?.component1() ?: this).take(100 - suffix.length) + suffix
}

fun List<Food>.total(part: (Food) -> Double) = sumOf(part)

// "Oats, Banana, Milk": as many of the names as fit in the API's 100 characters
val List<Food>.mealName: String
    get() {
        var name = firstOrNull()?.name.orEmpty()
        for (food in drop(1)) name = "$name, ${food.name}".takeIf { it.length <= 100 } ?: break
        return name
    }

// Whole calories with the phone's own thousands mark; grams to one place
fun whole(n: Double): String = NumberFormat.getIntegerInstance(Words.locale).format(n.roundToLong())
fun whole(n: Int): String = NumberFormat.getIntegerInstance(Words.locale).format(n)
fun grams(n: Double): String = NumberFormat.getNumberInstance(Words.locale).apply { maximumFractionDigits = 1 }.format(round(n * 10) / 10)

// The foods to pick from, copied from the website by gym-web/src/appFoods.test.jsx: about 100 popular ones, each
// with a usual portion, and 11,000 more. All per 100 g. With them, better foods for some of what was logged, and
// high-protein meals to log in one tap
class FoodLibrary(text: String) {
    class Item(val food: Food, val grams: Int, val lower: String, val words: List<String>)
    @Serializable
    class Idea(val name: String, val meal: Meal, val foods: List<Food>)
    @Serializable
    private class Rule(val pattern: String, val food: Food)
    @Serializable
    private class File(
        val popular: List<JsonArray>, val library: List<JsonArray>,
        val usNames: Map<String, String>, // the US name for foods the library only has under that one
        val swaps: List<Rule>, val ideas: List<Idea>, val recipes: List<Recipe>,
    )

    val language = Words.language // its foods are named in
    private val file = json.decodeFromString<File>(text)
    private val popular = file.popular.map { item(it, ::named) }
    private val library = file.library.map { item(it) }
    private val rules = file.swaps.map { Regex(it.pattern, RegexOption.IGNORE_CASE) to it.food.translated }
    val ideas = file.ideas.map { Idea(named(it.name), it.meal, it.foods.map { food -> food.translated }) }
    val recipes = file.recipes.map { it.translated } // the ready-made ones

    private fun item(row: JsonArray, named: (String) -> String = { it }): Item {
        val english = row[0].jsonPrimitive.content
        val name = named(english)
        val n = row.drop(1).map { it.jsonPrimitive.double }
        return Item(Food(name, n[0], n[1], n[2], n[3]), n.getOrNull(4)?.roundToInt() ?: 100, name.lowercase(), words(if (name == english) name.lowercase() else "$name $english".lowercase())) // found by its English name too
    }

    private fun words(text: String) = text.split(between).filter { it.isNotEmpty() }

    // The first 5 for what's typed, and how many there are. A food matches when each typed word starts one of
    // its words, in any order. The name itself comes first, then popular foods, then the rest, plainest first
    fun search(text: String): Pair<List<Item>, Int> {
        val typed = text.trim().lowercase()
        fun one(word: String) = if (word.length > 2) word.removeSuffix("s") else word
        val wanted = if (typed.length < 2) emptyList() else words(typed).map { word ->
            listOf(one(word)) + if (word.length > 3) file.usNames.filterKeys { it.startsWith(one(word)) }.values else emptyList()
        }
        if (wanted.isEmpty()) return emptyList<Item>() to 0
        val start = one(typed)
        fun rank(item: Item) = if (item.lower == typed || item.lower == start) 0 else if (item.lower.startsWith(start)) 1 else 2
        fun found(list: List<Item>) =
            list.filter { item -> wanted.all { ways -> item.words.any { word -> ways.any(word::startsWith) } } }.sortedBy(::rank)
        val all = found(popular) + found(library)
        return all.sortedBy { rank(it) != 0 }.take(5) to all.size
    }

    // The first rule that fits its name wins, so "cream cheese" is a cheese
    fun instead(food: Food): Food? = if (food.isWorthSwapping) rules.firstOrNull { it.first.containsMatchIn(food.name) }?.second else null

    companion object {
        private val between = Regex("[^\\p{L}\\p{N}%]+")

        // 700 KB: off the main thread
        fun read(context: Context) = FoodLibrary(context.resources.openRawResource(R.raw.foods).use { it.readBytes().decodeToString() })
    }
}

// What's wrong with a box, and whether more typing could still fix it, so it's worth a pause before saying so
data class Check(@param:StringRes val error: Int? = null, val args: List<String> = emptyList(), val wait: Boolean = true)

// A number box: right when it's blank or in the range
fun checkNumber(text: String, range: ClosedRange<Double>, @StringRes error: Int, vararg args: String): Check {
    val n = text.toDoubleOrNull() ?: 0.0
    return if (text.isEmpty() || n in range) Check() else Check(error, args.toList(), n < range.start)
}

// The food form as typed (FoodSheet.kt): its boxes hold the totals for all the servings
data class FoodForm(
    val name: String = "",
    val boxes: Map<Box, String> = emptyMap(),
    val servings: Int = 1,
    val per100: Food? = null, // picked or scanned, so its grams can be changed
    val grams: String = "",
    private val kcalTyped: Boolean = false,
    // One serving of what the boxes show, unrounded, so stepping Servings up and down never drifts
    private val one: Map<Box, Double> = emptyMap(),
) {
    enum class Box { Kcal, Protein, Carbs, Fat }

    constructor(food: Food) : this(
        food.name,
        mapOf(Box.Kcal to plain(food.kcal), Box.Protein to plain(food.proteinG), Box.Carbs to plain(food.carbsG), Box.Fat to plain(food.fatG)),
        kcalTyped = true,
    )

    private fun number(box: Box) = boxes[box]?.toDoubleOrNull() ?: 0.0

    private fun put(box: Box, text: String): FoodForm {
        val n = text.toDoubleOrNull()
        return copy(one = if (n == null) one - box else one + (box to n / servings), boxes = boxes + (box to text))
    }

    fun type(text: String, box: Box): FoodForm {
        val next = put(box, text)
        if (box == Box.Kcal) return next.copy(kcalTyped = text.isNotEmpty())
        if (kcalTyped) return next
        val kcal = 4 * next.number(Box.Protein) + 4 * next.number(Box.Carbs) + 9 * next.number(Box.Fat)
        return next.put(Box.Kcal, if (kcal == 0.0) "" else plain(round(kcal)))
    }

    // Boxes left blank stay blank
    private fun show() = copy(boxes = boxes + one.mapValues { (box, value) ->
        val n = value * servings
        plain(if (box == Box.Kcal) round(n) else round(n * 100) / 100)
    })

    fun step(n: Int) = copy(servings = n).show()

    // That many grams is one serving
    private fun fill(food: Food, grams: Int, typed: String?): FoodForm {
        val f = food.forGrams(grams, typed)
        return copy(name = f.name, one = mapOf(Box.Kcal to f.kcal, Box.Protein to f.proteinG, Box.Carbs to f.carbsG, Box.Fat to f.fatG)).show()
    }

    fun pick(food: Food, grams: Int) = copy(per100 = food, grams = "$grams").fill(food, grams, null)

    fun typeGrams(text: String): FoodForm {
        val next = copy(grams = text)
        val n = text.toIntOrNull() ?: 0
        return if (per100 != null && n > 0) next.fill(per100, n, name) else next
    }

    private val trimmed get() = name.trim().take(100)

    // As logged, and one serving of it for My foods
    val food get() = Food(trimmed.times(servings), number(Box.Kcal), number(Box.Protein), number(Box.Carbs), number(Box.Fat))
    val single: Food
        get() {
            if (servings == 1) return food
            fun g(box: Box) = round((one[box] ?: 0.0) * 100) / 100
            return Food(trimmed, round(one[Box.Kcal] ?: 0.0), g(Box.Protein), g(Box.Carbs), g(Box.Fat))
        }

    val nameCheck get() = Check(if (trimmed.isEmpty()) R.string.food_missing else null)
    fun check(box: Box): Check {
        val text = boxes[box].orEmpty()
        if (box != Box.Kcal) return checkNumber(text, 0.0..2000.0, R.string.grams_2000)
        return if (text.isEmpty()) Check(R.string.kcal_missing) else checkNumber(text, 0.0..10_000.0, R.string.kcal_wrong)
    }
    val isRight get() = nameCheck.error == null && Box.entries.all { check(it).error == null }

    companion object {
        const val MOST_SERVINGS = 20
    }
}
