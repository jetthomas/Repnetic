package com.jetthomas.repnetic

import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// GET /me/health: the answers behind the calorie target, each of them optional
@Serializable
data class Profile(
    val goal: Goal? = null,
    val birthDate: String? = null, // YYYY-MM-DD
    val sex: Sex? = null,
    val heightCm: Double? = null,
    val activity: Int? = null, // 1 (sedentary) to 5 (very active)
    val kcalTarget: Int? = null,
    // Their own macros, all three or none
    val proteinTargetG: Int? = null,
    val carbsTargetG: Int? = null,
    val fatTargetG: Int? = null,
    val weightKg: Double? = null,
) {
    @Serializable
    enum class Goal(val title: Int, val about: Int, val adjust: Int) {
        @SerialName("lose") Lose(R.string.goal_lose, R.string.goal_lose_about, -500),
        @SerialName("maintain") Maintain(R.string.goal_maintain, R.string.goal_maintain_about, 0),
        @SerialName("lean_bulk") LeanBulk(R.string.goal_lean_bulk, R.string.goal_lean_bulk_about, 250),
        @SerialName("bulk") Bulk(R.string.goal_bulk, R.string.goal_bulk_about, 500),
    }

    @Serializable
    enum class Sex {
        @SerialName("female") Female,
        @SerialName("male") Male,
    }

    // As the form was opened, so an old one can't undo what their PT or another device has set since
    @Serializable
    data class Was(
        val goal: Goal? = null, val kcalTarget: Int? = null, val proteinTargetG: Int? = null, val carbsTargetG: Int? = null, val fatTargetG: Int? = null,
    )

    val was get() = Was(goal, kcalTarget, proteinTargetG, carbsTargetG, fatTargetG)
    val ownMacros get() = listOfNotNull(proteinTargetG, carbsTargetG, fatTargetG)

    fun withTargetsOf(other: Profile) = copy(
        goal = other.goal, kcalTarget = other.kcalTarget,
        proteinTargetG = other.proteinTargetG, carbsTargetG = other.carbsTargetG, fatTargetG = other.fatTargetG,
    )
}

// Daily calories and macros for a profile: the website's sums (gym-web/src/targets.js), checked against it
// by CaloriesTest.kt
data class Targets(val kcal: Int, val proteinG: Int, val carbsG: Int, val fatG: Int, val raised: Raised? = null) {
    // Why an estimate is higher than the answers came to
    sealed interface Raised {
        data class ToLeast(val from: Int, val least: Int) : Raised
        data object Under18 : Raised
    }

    companion object {
        val own = 800.0..10_000.0 // the calories a member may set
        val levels = listOf(
            R.string.level_1 to R.string.level_1_about, R.string.level_2 to R.string.level_2_about, R.string.level_3 to R.string.level_3_about,
            R.string.level_4 to R.string.level_4_about, R.string.level_5 to R.string.level_5_about,
        )
        private val burns = listOf(1.2, 1.375, 1.55, 1.725, 1.9)

        // null: not enough to work it out. Their own macros win, then their own calories, then an estimate
        // (the Mifflin-St Jeor formula)
        fun of(p: Profile, today: LocalDate = LocalDate.now()): Targets? {
            if (p.proteinTargetG != null && p.carbsTargetG != null && p.fatTargetG != null) {
                return Targets(4 * p.proteinTargetG + 4 * p.carbsTargetG + 9 * p.fatTargetG, p.proteinTargetG, p.carbsTargetG, p.fatTargetG)
            }
            var raised: Raised? = null
            val kcal = if (p.kcalTarget != null && p.kcalTarget > 0) p.kcalTarget.toDouble() else {
                val burn = p.activity?.let { burns.getOrNull(it - 1) }
                if (p.weightKg == null || p.heightCm == null || p.birthDate == null || burn == null) return null
                val years = ChronoUnit.YEARS.between(LocalDate.parse(p.birthDate), today)
                // A constant per sex; "prefer not to say" uses the midpoint
                val bySex = when (p.sex) {
                    Profile.Sex.Male -> 5
                    Profile.Sex.Female -> -161
                    null -> -78
                }
                val resting = 10 * p.weightKg + 6.25 * p.heightCm - 5 * years + bySex
                fun day(adjust: Int) = round((resting * burn + adjust) / 10) * 10
                val from = day(p.goal?.adjust ?: 0)
                val least = if (p.sex == Profile.Sex.Female) 1200 else 1500 // the higher one with no sex given: the safer mistake
                val under18 = years < 18 && p.goal == Profile.Goal.Lose // nothing comes off
                val kcal = max(least.toDouble(), if (under18) day(0) else from)
                if (kcal > from) raised = if (under18) Raised.Under18 else Raised.ToLeast(from.toInt(), least)
                kcal
            }
            // 25% fat; 2 g of protein a kg, or 30% of the calories, but no more than the fat leaves room for; the rest carbs
            val fat = round(kcal * 0.25 / 9)
            val protein = min(floor((kcal - fat * 9) / 4), round(p.weightKg?.let { 2 * it } ?: (kcal * 0.3 / 4)))
            val carbs = max(0.0, round((kcal - protein * 4 - fat * 9) / 4))
            return Targets(kcal.toInt(), protein.toInt(), carbs.toInt(), fat.toInt(), raised)
        }

        private fun round(n: Double) = floor(n + 0.5)
    }
}
