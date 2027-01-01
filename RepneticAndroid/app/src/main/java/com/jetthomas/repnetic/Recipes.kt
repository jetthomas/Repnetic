package com.jetthomas.repnetic

import kotlin.math.floor
import kotlin.math.max
import kotlinx.serialization.Serializable

// One of the member's own (it has an id), or a ready-made one (it has a meal), which only a copy of can be changed.
// method: a step a line
@Serializable
data class Recipe(val id: Int? = null, val name: String, val meal: Meal? = null, val servings: Int, val method: String? = null, val foods: List<Food>) {
    val steps get() = method.orEmpty().lines().filter { it.isNotBlank() }

    // What was eaten of it as one food: "Chicken pasta (1.25 servings)", with its share of the totals
    fun serving(eaten: Double, say: Say): Food {
        fun share(part: (Food) -> Double) = foods.total(part) * eaten / max(1, servings)
        val title = if (eaten == 1.0) say(R.string.one_serving, arrayOf(name)) else say(R.string.many_servings, arrayOf(name, plain(eaten)))
        return Food(title, floor(share { it.kcal } + 0.5), tenth(share { it.proteinG }), tenth(share { it.carbsG }), tenth(share { it.fatG }))
    }

    // Servings eaten as typed. The API takes up to 10,000 kcal and 2,000 g of a macro as one food
    fun check(eaten: String): Check {
        if (eaten.isEmpty()) return Check(R.string.servings_missing)
        val range = checkNumber(eaten, 0.1..20.0, R.string.servings_wrong)
        val food = serving(eaten.toDoubleOrNull() ?: 0.0) { _, _ -> "" }
        val tooMuch = food.kcal > 10_000 || listOf(food.proteinG, food.carbsG, food.fatG).any { it > 2000 }
        return if (range.error == null && tooMuch) Check(R.string.servings_too_much, wait = false) else range
    }
}

// POST and PUT /me/recipes, as typed
data class RecipeDraft(
    val name: String = "", val servings: String = "1", val foods: List<Food> = emptyList(), val method: String = "",
    private val clientId: String = newId(), // the server makes it once, however many times it's sent
) {
    constructor(recipe: Recipe) : this(recipe.name, "${recipe.servings}", recipe.foods, recipe.method.orEmpty())

    @Serializable
    data class Sent(val name: String, val servings: Int, val foods: List<Food>, val method: String, val clientId: String)

    val nameCheck get() = Check(if (name.isBlank()) R.string.recipe_name_missing else null)
    val servingsCheck get() = if (servings.isEmpty()) Check(R.string.recipe_servings_missing) else checkNumber(servings, 1.0..50.0, R.string.recipe_servings_wrong)
    val isRight get() = nameCheck.error == null && servingsCheck.error == null && foods.isNotEmpty()
    val asRecipe get() = Recipe(name = name, servings = servings.toIntOrNull() ?: 1, foods = foods)
    val sent get() = Sent(name.trim(), servings.toIntOrNull() ?: 1, foods, method, clientId)
}
