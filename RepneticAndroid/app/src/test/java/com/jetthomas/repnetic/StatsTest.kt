package com.jetthomas.repnetic

import java.io.File
import java.time.LocalDate
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.double
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Test

// What the website makes of the same examples, written by gym-web/src/appTraining.test.jsx and appFoods.test.jsx
@Serializable
private class StatsCases(val insights: List<Insight>, val weekly: List<Weekly>, val muscleSets: List<MuscleSets>, val tape: Tapes) {
    @Serializable
    class Row(val weeks: Int, val value: Double, val label: String, val text: String)
    @Serializable
    class Pattern(val title: String, val measure: String, val rows: List<Row>)
    @Serializable
    class Point(val i: Int, val value: Int)
    @Serializable
    class Trend(val name: String, val points: List<Point>, val change: String)
    @Serializable
    class Insight(val data: Insights, val unit: WeightUnit, val good: Int, val thisWeek: String, val patterns: List<Pattern>, val trends: List<Trend>)
    @Serializable
    class Weekly(val days: Int, val `is`: List<JsonArray>)
    @Serializable
    class Tapes(val list: List<Tape>, val cm: List<JsonArray>, val `in`: List<JsonArray>, val toCm: List<List<Double>>, val wrong: List<JsonArray>)
}

class StatsTest {
    private val cases = json.decodeFromString<StatsCases>(File("src/test/resources/training-cases.json").readText())

    // The app's own texts, as there's no phone here to ask
    private val texts = Regex("<string name=\"([^\"]+)\"[^>]*>(.*?)</string>").findAll(File("src/main/res/values/strings.xml").readText())
        .associate { it.groupValues[1] to it.groupValues[2].replace("\\'", "'").replace("\\u00a0", "\u00a0") }
    private val names = R.string::class.java.fields.associate { it.getInt(null) to it.name }
    private val say: Say = { id, args -> texts.getValue(names.getValue(id)).format(*args) }

    private val JsonArray.texts get() = map { it.jsonPrimitive.content }

    @Test fun `patterns and lifts are the website's`() = cases.insights.forEach { site ->
        assertEquals(site.good, site.data.good)
        assertEquals(site.thisWeek, site.data.thisWeek(say))
        val mine = site.data.patterns(site.unit, say)
        assertEquals(site.patterns.map { it.title to it.measure }, mine.map { it.title to it.measure })
        site.patterns.flatMap { it.rows }.zip(mine.flatMap { it.rows }) { a, b ->
            assertEquals(Triple(a.label, a.weeks, a.text), Triple(b.label, b.weeks, b.text))
            assertEquals(a.value, b.value, 1e-9)
        }
        val trends = site.data.trends(site.unit)
        assertEquals(site.trends.map { t -> Triple(t.name, t.points.map { LinePoint(it.i, it.value) }, t.change) }, trends.map { Triple(it.name, it.points, it.change(site.unit, say)) })
    }

    @Test fun `sets a week are the website's`() = cases.weekly.forEach { site ->
        assertEquals(
            site.`is`.map { Triple(it.texts[0], it[1].jsonPrimitive.double, it.texts[2]) },
            Muscle.aWeek(cases.muscleSets, site.days).map { Triple(it.muscle, it.sets, Muscle.note(it.sets, say)) },
        )
    }

    @Test fun `measurements are the website's`() {
        val site = cases.tape
        for ((unit, rows) in listOf(Tape.Unit.cm to site.cm, Tape.Unit.`in` to site.`in`)) assertEquals(
            rows.map { Triple(it.texts[0], it[1].jsonPrimitive.double, it.texts[2]) },
            Tape.byPart(site.list).map { (first, last) -> Triple(last.part.name.lowercase(), unit.fromCm(last.cm), last.change(first, unit, say)) },
        )
        site.toCm.forEach { (inches, cm) -> assertEquals(cm, Tape.Unit.`in`.toCm(inches), 0.0) }
        site.wrong.forEach { case ->
            val check = Tape.Unit.valueOf(case.texts[1]).check(case.texts[0])
            assertEquals(case.texts[2], check.error?.let { say(it, check.args.toTypedArray()) }.orEmpty())
        }
    }

    @Test fun `servings of a recipe are the website's`() {
        @Serializable
        class Eaten(val recipe: String, val eaten: Double, val `is`: Food)
        @Serializable
        class Foods(val recipes: List<Eaten>)
        val ready = FoodLibrary(File("src/main/res/raw/foods.json").readText()).recipes
        assertEquals(16, ready.size)
        json.decodeFromString<Foods>(File("src/test/resources/calories.json").readText()).recipes.forEach { site ->
            assertEquals(site.`is`, ready.first { it.name == site.recipe }.serving(site.eaten, say))
        }
        val pasta = ready.first { it.name == "Chicken pasta" }
        assertEquals(listOf(R.string.servings_missing, R.string.servings_wrong, R.string.servings_wrong, null), listOf("", "0", "21", "1.25").map { pasta.check(it).error })
    }

    @Test fun `the longest run of weeks`() {
        assertEquals(0, longestStreak(emptySet()))
        // Sunday and the Monday after are two weeks; then one missed, then three over the new year
        assertEquals(3, longestStreak(listOf("2026-11-29", "2026-11-30", "2026-12-14", "2026-12-27", "2027-01-02", "2027-01-03").map(LocalDate::parse).toSet()))
    }

    @Test fun `the year shows only on far dates`() =
        assertEquals(listOf(false, false, false, true, true), listOf(0L, -60, -299, -300, 300).map { LocalDate.now().plusDays(it).isFar })
}
