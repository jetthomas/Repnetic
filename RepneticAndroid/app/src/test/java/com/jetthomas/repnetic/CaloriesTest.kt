package com.jetthomas.repnetic

import com.jetthomas.repnetic.FoodForm.Box
import java.io.File
import java.time.LocalDate
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

// What the website makes of the same examples, written by gym-web/src/appFoods.test.jsx
@Serializable
private class Cases(
    val today: String, val targets: List<Target>, val searches: List<Search>, val grams: List<Grams>, val servings: List<Servings>,
    val mealNames: List<Names>, val swaps: Swapped,
) {
    @Serializable
    class Target(val profile: Profile, val target: Numbers?)
    @Serializable
    class Numbers(val kcal: Int, val proteinG: Int, val carbsG: Int, val fatG: Int, val raised: Raised? = null)
    @Serializable
    class Raised(val from: Int, val min: Int? = null)
    @Serializable
    class Search(val text: String, val foods: List<String>, val total: Int)
    @Serializable
    class Grams(val food: Food, val grams: Int, val name: String? = null, val `is`: Food)
    @Serializable
    class Servings(val food: Food, val n: Int, val `is`: Food)
    @Serializable
    class Names(val names: List<String>, val `is`: String)
    @Serializable
    class Swapped(val logged: List<Food>, val low: List<Boolean>, val to: List<List<String>>)
}

private fun food(name: String, kcal: Int, protein: Double = 0.0, carbs: Double = 0.0, fat: Double = 0.0) = Food(name, kcal.toDouble(), protein, carbs, fat)

// The same cases as the iPhone's CaloriesTests.swift
class CaloriesTest {
    private val cases = json.decodeFromString<Cases>(javaClass.getResource("/calories.json")!!.readText())
    private val library by lazy { FoodLibrary(File("src/main/res/raw/foods.json").readText()) }

    @Test fun `a food dragged aside rests where the flick is going`() {
        assertEquals(0f, rest(20f, 0f, 400f, 88f))
        assertEquals(88f, rest(60f, 0f, 400f, 88f))
        assertEquals(400f, rest(260f, 0f, 400f, 88f)) // past 60%: deletes
        assertEquals(400f, rest(100f, 1200f, 400f, 88f)) // a flick
        assertEquals(0f, rest(100f, -800f, 400f, 88f)) // flicked back
    }

    @Test fun `targets are the website's`() {
        for (case in cases.targets) {
            val expected = case.target?.let {
                Targets(it.kcal, it.proteinG, it.carbsG, it.fatG, it.raised?.let { r -> if (r.min == null) Targets.Raised.Under18 else Targets.Raised.ToLeast(r.from, r.min) })
            }
            assertEquals(expected, Targets.of(case.profile, LocalDate.parse(cases.today)))
        }
    }

    @Test fun `search finds what the website finds`() {
        for (search in cases.searches) {
            val (foods, total) = library.search(search.text)
            assertEquals(search.text, search.foods, foods.map { it.food.name })
            assertEquals(search.text, search.total, total)
        }
    }

    @Test fun `portions are the website's`() {
        for (c in cases.grams) assertEquals(c.`is`, c.food.forGrams(c.grams, c.name))
        for (c in cases.servings) assertEquals(c.`is`, c.food.servings(c.n))
        for (c in cases.mealNames) assertEquals(c.`is`, c.names.map { food(it, 0) }.mealName)
    }

    @Test fun `swaps are the website's`() {
        val foods = cases.swaps.logged
        assertEquals(cases.swaps.low, foods.map { it.isWorthSwapping })
        assertEquals(cases.swaps.to, foods.mapNotNull { food -> library.instead(food)?.let { listOf(food.name, it.name) } })
        assertEquals(4, library.ideas.size)
    }

    @Test fun `the form keeps one serving exact`() {
        var form = FoodForm(name = "Curry")
        assertFalse(form.isRight) // no calories
        form = form.type("10", Box.Protein).type("20", Box.Carbs).type("5", Box.Fat)
        assertEquals("165", form.boxes[Box.Kcal]) // 4 a gram of protein and carbs, 9 of fat
        form = form.step(3)
        assertEquals("495", form.boxes[Box.Kcal])
        assertEquals("30", form.boxes[Box.Protein])
        form = form.type("500", Box.Kcal) // for all three
        assertEquals(food("Curry × 3", 500, 30.0, 60.0, 15.0), form.food)
        assertEquals(food("Curry", 167, 10.0, 20.0, 5.0), form.single)
        form = form.type("40", Box.Protein)
        assertEquals("500", form.boxes[Box.Kcal]) // typed, so the macros leave it alone
        assertEquals("500", form.step(1).step(3).boxes[Box.Kcal])
        assertEquals(Check(R.string.kcal_wrong, wait = false), form.type("10001", Box.Kcal).check(Box.Kcal))
    }

    @Test fun `picked foods follow their grams`() {
        var form = FoodForm().pick(food("Oats", 379, 13.2, 67.7, 6.5), 40)
        assertEquals(food("Oats (40 g)", 152, 5.0, 27.0, 3.0), form.food)
        form = form.copy(name = "My oats (40 g)").typeGrams("80")
        assertEquals("My oats (80 g)", form.name)
        assertEquals("303", form.boxes[Box.Kcal])
        assertEquals("303", form.typeGrams("").boxes[Box.Kcal])
    }

    @get:Rule val folder = TemporaryFolder()
    private val scope = CoroutineScope(Dispatchers.Unconfined)
    private val sent = mutableListOf<Pair<String, String?>>()
    private var answer: (String) -> String = { "[]" }

    private fun open() = Calories(scope, Kept(folder.root), "1") { method, path, body, _ ->
        val text = answer("$method $path")
        sent += "$method $path" to body
        text
    }

    @After fun stop() = scope.cancel()

    @Test fun `food with no signal waits, through a restart, and goes as the API takes it`() {
        answer = { throw ApiError(null, null) }
        val egg = food("Egg", 72, 6.3, fat = 5.0)
        assertTrue(open().log(listOf(egg, egg), Meal.Snacks, "2026-12-30"))
        val calories = open()
        assertEquals(listOf(egg, egg), calories.foods("2026-12-30").map { it.food })
        assertTrue(calories.foods("2026-12-29").isEmpty())
        answer = { "[]" }
        calories.send()
        val body = sent.first { it.first == "POST /me/food/many" }.second!!
        assertTrue(body, body.startsWith("""{"date":"2026-12-30","meal":"snacks","foods":[{"name":"Egg","kcal":72,"proteinG":6.3,"""))
        assertEquals(2, calories.foods("2026-12-30").size) // still there until the day loads again
        assertTrue(open().foods("2026-12-30").isEmpty())
    }

    @Test fun `a refused food is kept to say so, then discarded`() {
        answer = { throw ApiError(400, "Too many foods for one day.") }
        val calories = open()
        calories.log(listOf(food("Egg", 72)), Meal.Lunch, "2026-12-30")
        assertEquals("Too many foods for one day.", calories.refused!!.why)
        assertTrue(calories.foods("2026-12-30").isEmpty())
        calories.discardRefused()
        assertNull(open().refused)
    }

    @Test fun `a food that can't be removed comes back where it was`() = runBlocking {
        val entry = """{"id":%d,"meal":"lunch","name":"Food %d","kcal":72,"proteinG":6.3,"carbsG":0,"fatG":5}"""
        answer = { if ("29" in it) "[]" else "[${entry.format(1, 1)},${entry.format(2, 2)}]" }
        val calories = open()
        calories.load("2026-12-30")
        answer = { throw ApiError(500, null) }
        try {
            calories.remove(calories.foods("2026-12-30")[0].entry!!)
        } catch (e: ApiError) {
            assertEquals(500, e.status)
        }
        assertEquals(listOf("1", "2"), calories.foods("2026-12-30").map { it.id })
    }

    @Test fun `a target the member's PT set meanwhile stays`() = runBlocking {
        var tries = 0
        answer = {
            if (it.startsWith("PUT") && tries++ == 0) throw ApiError(409, null)
            """{"goal":"bulk","kcalTarget":3000}"""
        }
        val calories = open()
        calories.saveFirst(Profile(goal = Profile.Goal.Lose, heightCm = 180.0), null, weighedIn = false)
        val body = json.decodeFromString<JsonObject>(sent.last { it.first.startsWith("PUT") }.second!!)
        assertEquals("""{"goal":"bulk","heightCm":180.0,"kcalTarget":3000,"was":{"goal":"bulk","kcalTarget":3000}}""", "$body")
        assertNotNull(calories.target)
    }
}
