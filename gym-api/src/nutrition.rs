use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

use crate::extractors::{AuthUser, PlusUser};
use crate::models::{
    BodyWeight, DayQuery, Food, FoodEntry, GoalWeight, HealthProfile, Measurement, NewFood,
    NewFoods, NewRecipe, NewSavedMeal, RecentFoodQuery, SavedMeal, Water,
};
use crate::passwords::{fits, plain};
use crate::state::{
    ApiResult, AppState, Db, all_rows, allow, bad_request, batch, change_own, col, count_rows,
    insert_id, internal, one_row, set_user,
};
use tiberius::Row;

// Everything here is health information: every query is tied to the member's own id from the token,
// row-level security repeats that check in the database, and no admin route reads these tables.

const GOALS: [&str; 4] = ["lose", "maintain", "lean_bulk", "bulk"];
const MEALS: [&str; 4] = ["breakfast", "lunch", "dinner", "snacks"];
const NO_MEAL: &str = "Pick a meal from the list.";
const WEIGHT_KG: std::ops::RangeInclusive<f64> = 20.0..=500.0;
const BAD_WEIGHT: &str = "Weight must be 20 to 500 kg.";
const BAD_DATE: &str = "That date is out of range.";
const NO_ENTRY: &str = "Entry not found.";
const NO_RECIPE: &str = "Recipe not found.";
// Caps so one account can't fill the database's disk
const DAY_LIMIT: i32 = 100; // foods logged on one day
const DAY_FULL: &str = "That day is full: 100 entries is the limit.";
const MAX_SAVED_MEALS: i32 = 100;
const MAX_RECIPES: i32 = 100;
const MEAL_FOODS: usize = 30; // foods sent at once, or kept in one saved meal

// Far-off years make the database driver panic, and no member was born in 1850
pub fn sane(d: NaiveDate) -> bool {
    (1900..=2100).contains(&d.year())
}

// Foods and weigh-ins are logged for today or the days just gone. Any year would get round DAY_LIMIT:
// 100 foods on each of 70,000 days. A day ahead too, for members whose date is ahead of UTC's
fn recent(d: NaiveDate) -> bool {
    let today = chrono::Utc::now().date_naive();
    (today - chrono::Duration::days(366)..=today + chrono::Duration::days(1)).contains(&d)
}
const NOT_RECENT: &str = "Pick a day in the last year.";

// Every field is optional; this only rejects values that make no sense
pub fn check_profile(p: &HealthProfile) -> Result<(), &'static str> {
    if p.goal.as_deref().is_some_and(|g| !GOALS.contains(&g)) {
        return Err("Pick a goal from the list.");
    }
    if p.sex
        .as_deref()
        .is_some_and(|s| s != "male" && s != "female")
    {
        return Err("Sex must be male, female or left blank.");
    }
    if p.birth_date.is_some_and(|d| !sane(d)) {
        return Err(BAD_DATE);
    }
    // `today` files a weigh-in, so it gets the same window as put_weight
    if p.today.is_some_and(|d| !recent(d)) {
        return Err(NOT_RECENT);
    }
    if p.height_cm.is_some_and(|h| !(50.0..=272.0).contains(&h)) {
        return Err("Height must be 50 to 272 cm.");
    }
    if p.weight_kg.is_some_and(|w| !WEIGHT_KG.contains(&w)) {
        return Err(BAD_WEIGHT);
    }
    if p.activity.is_some_and(|a| !(1..=5).contains(&a)) {
        return Err("Pick an activity level from the list.");
    }
    if p.kcal_target.is_some_and(|k| !(800..=10_000).contains(&k)) {
        return Err("A calorie target must be 800 to 10,000.");
    }
    // Own macros: all three or none, and the calories they make in the same range as kcal_target
    match (p.protein_target_g, p.carbs_target_g, p.fat_target_g) {
        (None, None, None) => {}
        (Some(protein), Some(carbs), Some(fat)) => {
            if [protein, carbs, fat]
                .iter()
                .any(|g| !(0..=1000).contains(g))
            {
                return Err("Each macro must be 0 to 1,000 g.");
            }
            if !(800..=10_000).contains(&(4 * protein + 4 * carbs + 9 * fat)) {
                return Err("Your macros must come to 800 to 10,000 calories.");
            }
        }
        _ => return Err("Fill in protein, carbs and fat, or leave all three blank."),
    }
    Ok(())
}

// The limits every stored food meets, whether a member typed it or it came from a barcode
fn check_food_values(name: &str, kcal: i32, grams: [f64; 3]) -> Result<(), &'static str> {
    if name.is_empty() || !fits(name, 100) {
        return Err("Food name must be 1 to 100 characters.");
    }
    if !plain(name, false) {
        return Err("Food name can't contain hidden or control characters.");
    }
    if !(0..=10_000).contains(&kcal) {
        return Err("Calories must be 0 to 10,000.");
    }
    // NaN fails every comparison, so this rejects it too
    if grams.iter().any(|g| !(0.0..=2000.0).contains(g)) {
        return Err("Macros must be 0 to 2,000 g.");
    }
    Ok(())
}

// Checks a food entry before it is saved; returns the trimmed name
pub fn check_food(f: &NewFood) -> Result<&str, &'static str> {
    let name = f.name.trim();
    check_food_values(name, f.kcal, [f.protein_g, f.carbs_g, f.fat_g])?;
    if !MEALS.contains(&f.meal.as_str()) {
        return Err(NO_MEAL);
    }
    if !sane(f.date) {
        return Err(BAD_DATE);
    }
    // crypto.randomUUID() in the browser: 36 characters of hex and dashes
    if f.client_id
        .as_deref()
        .is_some_and(|c| c.len() != 36 || !c.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-'))
    {
        return Err("clientId must be a UUID");
    }
    Ok(name)
}

// Checks foods sent as a list (several logged at once, or a saved meal); returns their trimmed names
fn check_food_list(foods: &[Food]) -> Result<Vec<&str>, &'static str> {
    if foods.is_empty() || foods.len() > MEAL_FOODS {
        return Err("A meal holds 1 to 30 foods.");
    }
    foods
        .iter()
        .map(|f| {
            let name = f.name.trim();
            check_food_values(name, f.kcal, [f.protein_g, f.carbs_g, f.fat_g])?;
            Ok(name)
        })
        .collect()
}

// Checks a saved meal before it is kept; returns its trimmed name and its foods' trimmed names
pub fn check_saved_meal(m: &NewSavedMeal) -> Result<(&str, Vec<&str>), &'static str> {
    let name = m.name.trim();
    if name.is_empty() || !fits(name, 100) {
        return Err("Meal name must be 1 to 100 characters.");
    }
    if !plain(name, false) {
        return Err("Meal name can't contain hidden or control characters.");
    }
    Ok((name, check_food_list(&m.foods)?))
}

// Checks a recipe before it is kept; returns its trimmed name and method and its foods' trimmed names.
// The name stops at 80, so a logged serving's " (1.5 servings)" still fits a food's 100
pub fn check_recipe(r: &NewRecipe) -> Result<(&str, &str, Vec<&str>), &'static str> {
    let name = r.name.trim();
    if name.is_empty() || !fits(name, 80) {
        return Err("Recipe name must be 1 to 80 characters.");
    }
    if !plain(name, false) {
        return Err("Recipe name can't contain hidden or control characters.");
    }
    if !(1..=50).contains(&r.servings) {
        return Err("A recipe makes 1 to 50 servings.");
    }
    let method = r.method.trim();
    if !fits(method, 2000) {
        return Err("The method must be 2,000 characters or fewer.");
    }
    if !plain(method, true) {
        return Err("The method can't contain hidden characters.");
    }
    Ok((name, method, check_food_list(&r.foods)?))
}

// A food's name, calories and macros, from a FoodEntries (or SavedMealFoods) row
pub fn to_food(r: &Row) -> ApiResult<Food> {
    Ok(Food {
        name: col::<&str>(r, "Name")?.to_string(),
        kcal: col(r, "Kcal")?,
        protein_g: col(r, "ProteinG")?,
        carbs_g: col(r, "CarbsG")?,
        fat_g: col(r, "FatG")?,
    })
}

// The member's answers and their latest weight; null until they have saved some
pub async fn get_health(
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<Json<Option<HealthProfile>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    health_of(&mut db, user_id).await.map(Json)
}

// For the member's own route above, and their PT's (coaching.rs), on a connection tagged with them
pub async fn health_of(db: &mut Db, user_id: i32) -> ApiResult<Option<HealthProfile>> {
    let row = one_row(
        db,
        "SELECT p.Goal, p.BirthDate, p.Sex, p.HeightCm, p.Activity, p.KcalTarget,
           p.ProteinTargetG, p.CarbsTargetG, p.FatTargetG,
           (SELECT TOP 1 Kg FROM dbo.BodyWeights b WHERE b.UserId = p.UserId ORDER BY b.[Date] DESC) AS WeightKg
         FROM dbo.Profiles p WHERE p.UserId = @P1",
        &[&user_id],
    )
    .await?;
    Ok(row.map(|r| HealthProfile {
        goal: r.get::<&str, _>("Goal").map(str::to_string),
        birth_date: r.get("BirthDate"),
        sex: r.get::<&str, _>("Sex").map(str::to_string),
        height_cm: r.get("HeightCm"),
        activity: r.get("Activity"),
        kcal_target: r.get("KcalTarget"),
        protein_target_g: r.get("ProteinTargetG"),
        carbs_target_g: r.get("CarbsTargetG"),
        fat_target_g: r.get("FatTargetG"),
        weight_kg: r.get("WeightKg"),
        today: None,
    }))
}

// A PT's change: the goal and the targets only. Anything else they send is dropped: the client's
// answers and weigh-ins are theirs
pub async fn save_targets(db: &mut Db, user_id: i32, p: HealthProfile) -> ApiResult<()> {
    let p = HealthProfile {
        weight_kg: None,
        today: None,
        ..p.without_answers()
    };
    check_profile(&p).map_err(bad_request)?;
    // Locked like put_health's row
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.Profiles WITH (UPDLOCK, HOLDLOCK) SET Goal = @P2, KcalTarget = @P3,
                ProteinTargetG = @P4, CarbsTargetG = @P5, FatTargetG = @P6
         WHERE UserId = @P1;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.Profiles (UserId, Goal, KcalTarget, ProteinTargetG, CarbsTargetG, FatTargetG)
            VALUES (@P1, @P2, @P3, @P4, @P5, @P6);
         COMMIT;",
        &[
            &user_id,
            &p.goal,
            &p.kcal_target,
            &p.protein_target_g,
            &p.carbs_target_g,
            &p.fat_target_g,
        ],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

pub async fn put_health(
    AuthUser(user_id, mut db): AuthUser,
    Json(p): Json<HealthProfile>,
) -> ApiResult<StatusCode> {
    check_profile(&p).map_err(bad_request)?;
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Update the member's row, or make it the first time. UPDLOCK + HOLDLOCK lock the row,
    // or the gap where it would go, so two first saves at once can't both INSERT (a duplicate key, 500)
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.Profiles WITH (UPDLOCK, HOLDLOCK) SET Goal = @P2, BirthDate = @P3, Sex = @P4,
                HeightCm = @P5, Activity = @P6, KcalTarget = @P7,
                ProteinTargetG = @P8, CarbsTargetG = @P9, FatTargetG = @P10
         WHERE UserId = @P1;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.Profiles (UserId, Goal, BirthDate, Sex, HeightCm, Activity, KcalTarget,
                                      ProteinTargetG, CarbsTargetG, FatTargetG)
            VALUES (@P1, @P2, @P3, @P4, @P5, @P6, @P7, @P8, @P9, @P10);
         COMMIT;",
        &[
            &user_id,
            &p.goal,
            &p.birth_date,
            &p.sex,
            &p.height_cm,
            &p.activity,
            &p.kcal_target,
            &p.protein_target_g,
            &p.carbs_target_g,
            &p.fat_target_g,
        ],
    )
    .await
    .map_err(internal)?;
    // `today` is the member's own date, not the server's
    if let (Some(kg), Some(day)) = (p.weight_kg, p.today) {
        log_weight(&mut db, user_id, day, kg).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

// A weight is one row per day in the weight log: a second weigh-in that day replaces the first.
// Locked the same way as the profile in put_health
async fn log_weight(db: &mut Db, user_id: i32, day: NaiveDate, kg: f64) -> ApiResult<()> {
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.BodyWeights WITH (UPDLOCK, HOLDLOCK) SET Kg = @P3
         WHERE UserId = @P1 AND [Date] = @P2;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.BodyWeights (UserId, [Date], Kg) VALUES (@P1, @P2, @P3);
         COMMIT;",
        &[&user_id, &day, &kg],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

// The member's last 90 weigh-ins, oldest first, for the weight trend on the Calories screen
pub async fn list_weights(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Vec<BodyWeight>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    weights_of(&mut db, user_id).await.map(Json)
}

pub async fn weights_of(db: &mut Db, user_id: i32) -> ApiResult<Vec<BodyWeight>> {
    let rows = all_rows(
        db,
        "SELECT [Date], Kg FROM (
           SELECT TOP 90 [Date], Kg FROM dbo.BodyWeights WHERE UserId = @P1 ORDER BY [Date] DESC
         ) w ORDER BY [Date]",
        &[&user_id],
    )
    .await?;
    let mut out = Vec::new();
    for r in &rows {
        out.push(BodyWeight {
            date: col(r, "Date")?,
            kg: col(r, "Kg")?,
        });
    }
    Ok(out)
}

// The weight the member is aiming for, for the Weight card. A route of its own, not part of
// HealthProfile: an app from before it saves that whole, which would clear it, and a PT sees that
pub async fn get_goal_weight(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<GoalWeight>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    let row = one_row(
        &mut db,
        "SELECT GoalKg FROM dbo.Profiles WHERE UserId = @P1",
        &[&user_id],
    )
    .await?;
    Ok(Json(GoalWeight {
        kg: row.and_then(|r| r.get("GoalKg")),
    }))
}

pub async fn put_goal_weight(
    AuthUser(user_id, mut db): AuthUser,
    Json(goal): Json<GoalWeight>,
) -> ApiResult<StatusCode> {
    if goal.kg.is_some_and(|kg| !WEIGHT_KG.contains(&kg)) {
        return Err(bad_request(BAD_WEIGHT));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Locked like put_health's row
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.Profiles WITH (UPDLOCK, HOLDLOCK) SET GoalKg = @P2 WHERE UserId = @P1;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.Profiles (UserId, GoalKg) VALUES (@P1, @P2);
         COMMIT;",
        &[&user_id, &goal.kg],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

const WATER_ML: std::ops::RangeInclusive<i32> = 0..=10_000;
// The day's water in ml; 0 when none is logged
pub async fn get_water(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<DayQuery>,
) -> ApiResult<Json<Water>> {
    if !sane(q.date) {
        return Err(bad_request(BAD_DATE));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    let row = one_row(
        &mut db,
        "SELECT Ml FROM dbo.WaterIntake WHERE UserId = @P1 AND [Date] = @P2",
        &[&user_id, &q.date],
    )
    .await?;
    let ml = match row {
        Some(r) => col(&r, "Ml")?,
        None => 0,
    };
    Ok(Json(Water { date: q.date, ml }))
}
// Sets the day's total (it doesn't add to it), so sending it twice is harmless
pub async fn put_water(
    AuthUser(user_id, mut db): AuthUser,
    Json(w): Json<Water>,
) -> ApiResult<StatusCode> {
    if !recent(w.date) {
        return Err(bad_request(NOT_RECENT));
    }
    if !WATER_ML.contains(&w.ml) {
        return Err(bad_request("Water must be 0 to 10,000 ml."));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    // The same update-or-insert as log_weight (line 237), like Rails' upsert
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.WaterIntake WITH (UPDLOCK, HOLDLOCK) SET Ml = @P3
         WHERE UserId = @P1 AND [Date] = @P2;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.WaterIntake (UserId, [Date], Ml) VALUES (@P1, @P2, @P3);
         COMMIT;",
        &[&user_id, &w.date, &w.ml],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

// A quick weigh-in, without the rest of the profile
pub async fn put_weight(
    AuthUser(user_id, mut db): AuthUser,
    Json(w): Json<BodyWeight>,
) -> ApiResult<StatusCode> {
    if !recent(w.date) {
        return Err(bad_request(NOT_RECENT));
    }
    // NaN fails contains(), so this rejects it too
    if !WEIGHT_KG.contains(&w.kg) {
        return Err(bad_request(BAD_WEIGHT));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    log_weight(&mut db, user_id, w.date, w.kg).await?;
    Ok(StatusCode::NO_CONTENT)
}

// A weigh-in typed wrong, or one the member doesn't want kept
pub async fn delete_weight(
    AuthUser(user_id, mut db): AuthUser,
    Path(date): Path<NaiveDate>,
) -> ApiResult<StatusCode> {
    if !sane(date) {
        return Err(bad_request(BAD_DATE));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    change_own(
        &mut db,
        "DELETE FROM dbo.BodyWeights WHERE UserId = @P1 AND [Date] = @P2",
        &[&user_id, &date],
        "Weigh-in not found.",
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

const BODY_PARTS: [&str; 5] = ["waist", "chest", "hips", "arm", "thigh"];
const MEASUREMENT_CM: std::ops::RangeInclusive<f64> = 10.0..=300.0;
const NO_MEASUREMENT: &str = "Measurement not found.";

// shortcut: the latest 500 (100 days of all five parts); page it if members log more than that
// The member's measurements, oldest first: the card shows each part's latest and its change since
// the first
pub async fn list_measurements(
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<Json<Vec<Measurement>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    let rows = all_rows(
        &mut db,
        "SELECT [Date], Part, Cm FROM (
           SELECT TOP 500 [Date], Part, Cm FROM dbo.BodyMeasurements
           WHERE UserId = @P1 ORDER BY [Date] DESC
         ) m ORDER BY [Date], Part",
        &[&user_id],
    )
    .await?;
    let mut out = Vec::new();
    for r in &rows {
        out.push(Measurement {
            date: col(r, "Date")?,
            part: col::<&str>(r, "Part")?.to_string(),
            cm: col(r, "Cm")?,
        });
    }
    Ok(Json(out))
}

// One part on one day; a second one replaces it, like a weigh-in
pub async fn put_measurement(
    AuthUser(user_id, mut db): AuthUser,
    Json(m): Json<Measurement>,
) -> ApiResult<StatusCode> {
    if !recent(m.date) {
        return Err(bad_request(NOT_RECENT));
    }
    if !BODY_PARTS.contains(&m.part.as_str()) {
        return Err(bad_request("Pick a body part from the list."));
    }
    // NaN fails contains(), so this rejects it too
    if !MEASUREMENT_CM.contains(&m.cm) {
        return Err(bad_request("A measurement must be 10 to 300 cm."));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    // The same update-or-insert as log_weight
    db.execute(
        "BEGIN TRANSACTION;
         UPDATE dbo.BodyMeasurements WITH (UPDLOCK, HOLDLOCK) SET Cm = @P4
         WHERE UserId = @P1 AND [Date] = @P2 AND Part = @P3;
         IF @@ROWCOUNT = 0
            INSERT INTO dbo.BodyMeasurements (UserId, [Date], Part, Cm) VALUES (@P1, @P2, @P3, @P4);
         COMMIT;",
        &[&user_id, &m.date, &m.part, &m.cm],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_measurement(
    AuthUser(user_id, mut db): AuthUser,
    Path((date, part)): Path<(NaiveDate, String)>,
) -> ApiResult<StatusCode> {
    if !sane(date) {
        return Err(bad_request(BAD_DATE));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    change_own(
        &mut db,
        "DELETE FROM dbo.BodyMeasurements WHERE UserId = @P1 AND [Date] = @P2 AND Part = @P3",
        &[&user_id, &date, &part],
        NO_MEASUREMENT,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// Removes everything this file stores about the member, for good
pub async fn delete_health(AuthUser(user_id, mut db): AuthUser) -> ApiResult<StatusCode> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    db.execute(
        "DELETE FROM dbo.FoodEntries WHERE UserId = @P1;
         DELETE FROM dbo.SavedMeals WHERE UserId = @P1;
         DELETE FROM dbo.BodyWeights WHERE UserId = @P1;
         DELETE FROM dbo.WaterIntake WHERE UserId = @P1;
         DELETE FROM dbo.BodyMeasurements WHERE UserId = @P1;
         DELETE FROM dbo.Profiles WHERE UserId = @P1;",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_food(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<DayQuery>,
) -> ApiResult<Json<Vec<FoodEntry>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    food_of(&mut db, user_id, q.date).await.map(Json)
}

pub async fn food_of(db: &mut Db, user_id: i32, date: NaiveDate) -> ApiResult<Vec<FoodEntry>> {
    if !sane(date) {
        return Err(bad_request(BAD_DATE));
    }
    let rows = all_rows(
        db,
        "SELECT Id, Meal, Name, Kcal, ProteinG, CarbsG, FatG FROM dbo.FoodEntries
         WHERE UserId = @P1 AND [Date] = @P2 ORDER BY Id",
        &[&user_id, &date],
    )
    .await?;
    let mut out = Vec::new();
    for r in &rows {
        out.push(FoodEntry {
            id: col(r, "Id")?,
            meal: col::<&str>(r, "Meal")?.to_string(),
            food: to_food(r)?,
        });
    }
    Ok(out)
}

// The 20 foods the member logged most recently, each once, to add again in one tap; with a meal,
// only foods logged to that meal
pub async fn recent_food(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<RecentFoodQuery>,
) -> ApiResult<Json<Vec<Food>>> {
    if !q.meal.is_empty() && !MEALS.contains(&q.meal.as_str()) {
        return Err(bad_request(NO_MEAL));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    let rows = all_rows(
        &mut db,
        "SELECT TOP 20 Name, Kcal, ProteinG, CarbsG, FatG FROM dbo.FoodEntries
         WHERE UserId = @P1 AND Meal = COALESCE(NULLIF(@P2, ''), Meal)
         GROUP BY Name, Kcal, ProteinG, CarbsG, FatG
         ORDER BY MAX(Id) DESC",
        &[&user_id, &q.meal.as_str()],
    )
    .await?;
    Ok(Json(rows.iter().map(to_food).collect::<ApiResult<_>>()?))
}

pub async fn add_food(
    AuthUser(user_id, mut db): AuthUser,
    Json(f): Json<NewFood>,
) -> ApiResult<StatusCode> {
    let name = check_food(&f).map_err(bad_request)?;
    // Here, not in check_food: update_food never moves an entry to another day, so an old one can be edited
    if !recent(f.date) {
        return Err(bad_request(NOT_RECENT));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    // A phone that never heard our answer sends the food again: it's stored already.
    // Two copies arriving in the same instant: the unique index fails the second (insert_food)
    if let Some(c) = &f.client_id {
        let sql = "SELECT COUNT(*) FROM dbo.FoodEntries WHERE UserId = @P1 AND ClientId = @P2";
        if count_rows(&mut db, sql, &[&user_id, c]).await? > 0 {
            return Ok(StatusCode::OK);
        }
    }
    if day_count(&mut db, user_id, f.date).await? >= DAY_LIMIT {
        return Err(bad_request(DAY_FULL));
    }
    let macros = [f.protein_g, f.carbs_g, f.fat_g];
    let client_id = f.client_id.as_deref();
    let stored = insert_food(
        &mut db, user_id, f.date, &f.meal, name, f.kcal, macros, client_id,
    )
    .await?;
    Ok(if stored {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    })
}

// One logged food, its name already checked; client_id as for add_food. false = a copy with this
// client_id is stored already
#[allow(clippy::too_many_arguments)]
async fn insert_food(
    db: &mut Db,
    user_id: i32,
    day: NaiveDate,
    meal: &str,
    name: &str,
    kcal: i32,
    [protein_g, carbs_g, fat_g]: [f64; 3],
    client_id: Option<&str>,
) -> ApiResult<bool> {
    let added = db.execute(
        "INSERT INTO dbo.FoodEntries (UserId, [Date], Meal, Name, Kcal, ProteinG, CarbsG, FatG, ClientId)
         VALUES (@P1, @P2, @P3, @P4, @P5, @P6, @P7, @P8, @P9)",
        &[
            &user_id, &day, &meal, &name, &kcal, &protein_g, &carbs_g, &fat_g, &client_id,
        ],
    )
    .await;
    match added {
        Ok(_) => Ok(true),
        // 2627 / 2601: UX_FoodEntries_User_Client, a copy with this clientId that came in the same
        // instant is stored already. false = not added, nothing wrong
        Err(tiberius::error::Error::Server(e))
            if client_id.is_some() && (e.code() == 2627 || e.code() == 2601) =>
        {
            Ok(false)
        }
        Err(e) => Err(internal(e)),
    }
}

// How many foods the member has logged on `day`, for the per-day cap
async fn day_count(db: &mut Db, user_id: i32, day: NaiveDate) -> ApiResult<i32> {
    count_rows(
        db,
        "SELECT COUNT(*) FROM dbo.FoodEntries WHERE UserId = @P1 AND [Date] = @P2",
        &[&user_id, &day],
    )
    .await
}

// Several foods into one meal in one go: copying the day before, or logging a saved meal.
// All or none: a day that can't fit them all gets none of them
pub async fn add_foods(
    AuthUser(user_id, mut db): AuthUser,
    Json(f): Json<NewFoods>,
) -> ApiResult<StatusCode> {
    let names = check_food_list(&f.foods).map_err(bad_request)?;
    if !MEALS.contains(&f.meal.as_str()) {
        return Err(bad_request(NO_MEAL));
    }
    if !recent(f.date) {
        return Err(bad_request(NOT_RECENT));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    // At most 30 foods, so the cast can't wrap
    if day_count(&mut db, user_id, f.date).await? + names.len() as i32 > DAY_LIMIT {
        return Err(bad_request(DAY_FULL));
    }
    // One statement, so all or none without a transaction. LOOP JOIN as in
    // workouts::insert_exercises: a scan for the foreign key would deadlock two saves
    db.execute(
        "INSERT INTO dbo.FoodEntries (UserId, [Date], Meal, Name, Kcal, ProteinG, CarbsG, FatG)
         SELECT @P1, @P2, @P3, Name, Kcal, ProteinG, CarbsG, FatG
         FROM OPENJSON(@P4) WITH (Position INT '$.position', Name NVARCHAR(MAX) '$.name',
                                  Kcal INT '$.kcal', ProteinG FLOAT '$.proteinG',
                                  CarbsG FLOAT '$.carbsG', FatG FLOAT '$.fatG')
         ORDER BY Position
         OPTION (LOOP JOIN)",
        &[
            &user_id,
            &f.date,
            &f.meal.as_str(),
            &foods_json(&names, &f.foods),
        ],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::CREATED)
}

// The member's saved meals, plain ones ("My foods" in the food sheet) or recipes, by name, each with
// its foods in order
async fn saved(db: &mut Db, user_id: i32, recipes: bool) -> ApiResult<Vec<SavedMeal>> {
    let kind = if recipes { "IS NOT NULL" } else { "IS NULL" };
    let rows = all_rows(
        db,
        &format!(
            "SELECT m.Id, m.Name AS MealName, m.Servings, m.Method,
                    f.Name, f.Kcal, f.ProteinG, f.CarbsG, f.FatG
             FROM dbo.SavedMeals m
             JOIN dbo.SavedMealFoods f ON f.SavedMealId = m.Id
             WHERE m.UserId = @P1 AND m.Servings {kind}
             ORDER BY m.Name, m.Id, f.Position"
        ),
        &[&user_id],
    )
    .await?;
    // One row per food; rows for the same meal arrive together
    let mut out: Vec<SavedMeal> = Vec::new();
    for r in &rows {
        let id: i32 = col(r, "Id")?;
        if out.last().map(|m| m.id) != Some(id) {
            out.push(SavedMeal {
                id,
                name: col::<&str>(r, "MealName")?.to_string(),
                servings: r.get("Servings"),
                method: r.get::<&str, _>("Method").map(str::to_string),
                foods: vec![],
            });
        }
        if let Some(meal) = out.last_mut() {
            meal.foods.push(to_food(r)?);
        }
    }
    Ok(out)
}

// Foods with their checked names, in order, as the OPENJSON inserts read them
fn foods_json(names: &[&str], foods: &[Food]) -> String {
    let rows: Vec<Value> = names
        .iter()
        .zip(foods)
        .enumerate()
        .map(|(i, (name, f))| {
            json!({ "position": i, "name": name, "kcal": f.kcal, "proteinG": f.protein_g,
                    "carbsG": f.carbs_g, "fatG": f.fat_g })
        })
        .collect();
    Value::Array(rows).to_string()
}

// A saved meal's foods, in order, inside its caller's transaction, in one statement (LOOP JOIN as above)
async fn insert_foods(db: &mut Db, id: i32, names: &[&str], foods: &[Food]) -> ApiResult<()> {
    db.execute(
        "INSERT INTO dbo.SavedMealFoods (SavedMealId, Position, Name, Kcal, ProteinG, CarbsG, FatG)
         SELECT @P1, Position, Name, Kcal, ProteinG, CarbsG, FatG
         FROM OPENJSON(@P2) WITH (Position INT '$.position', Name NVARCHAR(MAX) '$.name',
                                  Kcal INT '$.kcal', ProteinG FLOAT '$.proteinG',
                                  CarbsG FLOAT '$.carbsG', FatG FLOAT '$.fatG')
         ORDER BY Position
         OPTION (LOOP JOIN)",
        &[&id, &foods_json(names, foods)],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

// The member's saved meals ("My foods" in the food sheet), by name. Not recipes: an older app would
// log a recipe's every serving at once
pub async fn list_saved_meals(
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<Json<Vec<SavedMeal>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    Ok(Json(saved(&mut db, user_id, false).await?))
}

pub async fn create_saved_meal(
    AuthUser(user_id, mut db): AuthUser,
    Json(m): Json<NewSavedMeal>,
) -> ApiResult<StatusCode> {
    let (name, names) = check_saved_meal(&m).map_err(bad_request)?;
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Same as add_foods: an early return closes the connection, which undoes the transaction
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // Counted inside it and locked, like create_recipe, so two at once can't both take the last place
    let count = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.SavedMeals WITH (UPDLOCK, HOLDLOCK)
         WHERE UserId = @P1 AND Servings IS NULL",
        &[&user_id],
    )
    .await?;
    if count >= MAX_SAVED_MEALS {
        return Err(bad_request("You can keep up to 100 saved meals."));
    }
    let id = insert_id(
        &mut db,
        "INSERT INTO dbo.SavedMeals (UserId, Name) OUTPUT INSERTED.Id VALUES (@P1, @P2)",
        &[&user_id, &name],
    )
    .await?;
    insert_foods(&mut db, id, &names, &m.foods).await?;
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::CREATED)
}

pub async fn delete_saved_meal(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Its foods cascade. Not a recipe: those go through delete_recipe, which needs Plus
    change_own(
        &mut db,
        "DELETE FROM dbo.SavedMeals WHERE Id = @P1 AND UserId = @P2 AND Servings IS NULL",
        &[&id, &user_id],
        "Saved meal not found.",
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// The member's recipes (Plus), by name
pub async fn list_recipes(PlusUser(user_id, mut db): PlusUser) -> ApiResult<Json<Vec<SavedMeal>>> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    Ok(Json(saved(&mut db, user_id, true).await?))
}

pub async fn create_recipe(
    PlusUser(user_id, mut db): PlusUser,
    Json(r): Json<NewRecipe>,
) -> ApiResult<StatusCode> {
    let (name, method, names) = check_recipe(&r).map_err(bad_request)?;
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Same as add_foods: an early return closes the connection, which undoes the transaction
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // Counted inside it and locked like put_health's row, so two at once can't both take the last place
    let count = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.SavedMeals WITH (UPDLOCK, HOLDLOCK)
         WHERE UserId = @P1 AND Servings IS NOT NULL",
        &[&user_id],
    )
    .await?;
    if count >= MAX_RECIPES {
        return Err(bad_request("You can keep up to 100 recipes."));
    }
    let id = insert_id(
        &mut db,
        "INSERT INTO dbo.SavedMeals (UserId, Name, Servings, Method) OUTPUT INSERTED.Id
         VALUES (@P1, @P2, @P3, @P4)",
        &[&user_id, &name, &r.servings, &method],
    )
    .await?;
    insert_foods(&mut db, id, &names, &r.foods).await?;
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::CREATED)
}

// Replaces a recipe: its name, servings and method, and all its foods
pub async fn update_recipe(
    PlusUser(user_id, mut db): PlusUser,
    Path(id): Path<i32>,
    Json(r): Json<NewRecipe>, // Json must be the last argument
) -> ApiResult<StatusCode> {
    let (name, method, names) = check_recipe(&r).map_err(bad_request)?;
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Same as update_routine: an early return closes the connection, which undoes the transaction
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // Only the member's own, and only a recipe: a plain saved meal can't be turned into one here
    change_own(
        &mut db,
        "UPDATE dbo.SavedMeals SET Name = @P3, Servings = @P4, Method = @P5
         WHERE Id = @P1 AND UserId = @P2 AND Servings IS NOT NULL",
        &[&id, &user_id, &name, &r.servings, &method],
        NO_RECIPE,
    )
    .await?;
    db.execute(
        "DELETE FROM dbo.SavedMealFoods WHERE SavedMealId = @P1",
        &[&id],
    )
    .await
    .map_err(internal)?;
    insert_foods(&mut db, id, &names, &r.foods).await?;
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::OK)
}

pub async fn delete_recipe(
    PlusUser(user_id, mut db): PlusUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    // Its foods cascade
    change_own(
        &mut db,
        "DELETE FROM dbo.SavedMeals WHERE Id = @P1 AND UserId = @P2 AND Servings IS NOT NULL",
        &[&id, &user_id],
        NO_RECIPE,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn delete_food(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    change_own(
        &mut db,
        "DELETE FROM dbo.FoodEntries WHERE Id = @P1 AND UserId = @P2",
        &[&id, &user_id],
        NO_ENTRY,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// Changes a logged food's name, calories and macros. Its day and meal stay, so the per-day cap holds
pub async fn update_food(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
    Json(f): Json<NewFood>,
) -> ApiResult<StatusCode> {
    let name = check_food(&f).map_err(bad_request)?;
    set_user(&mut db, user_id).await.map_err(internal)?;
    change_own(
        &mut db,
        "UPDATE dbo.FoodEntries SET Name = @P1, Kcal = @P2, ProteinG = @P3, CarbsG = @P4, FatG = @P5
         WHERE Id = @P6 AND UserId = @P7",
        &[&name, &f.kcal, &f.protein_g, &f.carbs_g, &f.fat_g, &id, &user_id],
        NO_ENTRY,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}
// Plus: a packaged food by its barcode, per 100 g. Looked up on Open Food Facts the first time,
// then kept in dbo.BarcodeFoods, so repeat scans are instant and stay under their limit
// of 15 product reads a minute. API: https://openfoodfacts.github.io/openfoodfacts-server/api/
pub async fn barcode_food(
    State(state): State<Arc<AppState>>,
    PlusUser(user_id, mut db): PlusUser,
    Path(code): Path<String>,
) -> ApiResult<Json<Food>> {
    // EAN-8, UPC-A (12), EAN-13 and GTIN-14 are 8 to 14 digits
    if !(8..=14).contains(&code.len()) || !code.bytes().all(|b| b.is_ascii_digit()) {
        return Err(bad_request("That isn't a food barcode."));
    }
    // Not member data, so no set_user: every member shares one cache
    if let Some(r) = one_row(
        &mut db,
        "SELECT Name, Kcal, ProteinG, CarbsG, FatG FROM dbo.BarcodeFoods WHERE Code = @P1",
        &[&code.as_str()],
    )
    .await?
    {
        return Ok(Json(to_food(&r)?));
    }
    // Every scan not in the cache uses the app's one Open Food Facts allowance, so one member can't
    // spend it all (made-up codes are never cached): 10 at once, then one more every 6 s
    if !allow(&mut db, &format!("barcode:{user_id}"), 6, 10).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Too many scans. Wait a minute and try again.".into(),
        ));
    }
    let not_found = || {
        (
            StatusCode::NOT_FOUND,
            "We couldn't find that food. Type it in instead.".to_string(),
        )
    };
    // v2, not v3: v3.6 answers this request with an empty nutriments object
    let res = state
        .http
        .get(format!(
            "https://world.openfoodfacts.org/api/v2/product/{code}.json"
        ))
        .query(&[("fields", "product_name,nutriments")])
        .header(reqwest::header::USER_AGENT, &state.food_user_agent)
        .send()
        .await
        .map_err(internal)?;
    // An unknown barcode is a 404 with {"status":0}; anything else not OK (503 = their limit) is a retry later
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Err(not_found());
    }
    if !res.status().is_success() {
        return Err((
            StatusCode::SERVICE_UNAVAILABLE,
            "The food database is busy. Try again in a minute.".to_string(),
        ));
    }
    let body: Value = res.json().await.map_err(internal)?;
    if body["status"].as_i64() != Some(1) {
        return Err(not_found());
    }
    let product = &body["product"];
    let n = &product["nutriments"];
    let mut name = product["product_name"]
        .as_str()
        .unwrap_or("")
        .trim()
        .to_string();
    // FoodEntries.Name holds 100; leave room for " (100 g)"
    while !fits(&name, 92) {
        name.pop();
    }
    let Some(kcal) = n["energy-kcal_100g"].as_f64() else {
        return Err(not_found());
    };
    let grams = |key: &str| n[key].as_f64().unwrap_or(0.0);
    let food = Food {
        name: format!("{name} (100 g)"),
        kcal: kcal.round() as i32,
        protein_g: grams("proteins_100g"),
        carbs_g: grams("carbohydrates_100g"),
        fat_g: grams("fat_100g"),
    };
    // Outside data gets the same checks as a member's own entry; `name` is the product's own, without " (100 g)"
    if name.is_empty()
        || check_food_values(
            &food.name,
            food.kcal,
            [food.protein_g, food.carbs_g, food.fat_g],
        )
        .is_err()
    {
        return Err(not_found());
    }
    // Two members scanning the same new food at once: the second insert fails, which is fine
    if let Err(e) = db
        .execute(
            "INSERT INTO dbo.BarcodeFoods (Code, Name, Kcal, ProteinG, CarbsG, FatG)
             VALUES (@P1, @P2, @P3, @P4, @P5, @P6)",
            &[
                &code.as_str(),
                &food.name.as_str(),
                &food.kcal,
                &food.protein_g,
                &food.carbs_g,
                &food.fat_g,
            ],
        )
        .await
    {
        eprintln!("barcode cache: {e}");
    }
    Ok(Json(food))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn food(name: &str, meal: &str, kcal: i32, protein_g: f64) -> NewFood {
        NewFood {
            date: NaiveDate::from_ymd_opt(2026, 11, 17).unwrap(),
            meal: meal.into(),
            name: name.into(),
            kcal,
            protein_g,
            carbs_g: 0.0,
            fat_g: 0.0,
            client_id: None,
        }
    }

    #[test]
    fn food_is_checked() {
        assert_eq!(
            check_food(&food(" Oats ", "breakfast", 300, 10.0)),
            Ok("Oats")
        );
        assert!(
            check_food(&food("", "breakfast", 300, 10.0)).is_err(),
            "no name"
        );
        assert!(
            check_food(&food("Oats\u{7}", "breakfast", 300, 10.0)).is_err(),
            "control character"
        );
        assert!(
            check_food(&food("Oats", "brunch", 300, 10.0)).is_err(),
            "unknown meal"
        );
        assert!(
            check_food(&food("Oats", "lunch", -1, 10.0)).is_err(),
            "negative calories"
        );
        assert!(
            check_food(&food("Oats", "lunch", 300, f64::NAN)).is_err(),
            "NaN macro"
        );
        let with_id = |c: &str| NewFood {
            client_id: Some(c.into()),
            ..food("Oats", "lunch", 300, 10.0)
        };
        assert!(check_food(&with_id("0b8f5c2e-6a1d-4c3b-9e7f-2d4a6b8c0e1f")).is_ok());
        assert!(
            check_food(&with_id("not-a-uuid")).is_err(),
            "client id not a UUID"
        );
    }

    #[test]
    fn food_and_weigh_ins_are_for_recent_days() {
        let today = chrono::Utc::now().date_naive();
        let day = |n: i64| today + chrono::Duration::days(n);
        assert!(recent(today) && recent(day(-366)), "today, and a year back");
        assert!(recent(day(1)), "a member whose date is ahead of UTC's");
        assert!(!recent(day(-367)), "more than a year back");
        assert!(!recent(day(2)), "the future");
    }

    #[test]
    fn barcode_foods_meet_the_same_limits() {
        assert!(check_food_values("Oats (100 g)", 389, [16.9, 66.3, 6.9]).is_ok());
        assert!(
            check_food_values("Oats (100 g)", 389, [2001.0, 0.0, 0.0]).is_err(),
            "too much protein"
        );
        assert!(
            check_food_values("Oats (100 g)", 10_001, [0.0; 3]).is_err(),
            "too many calories"
        );
    }

    fn plain_food(name: &str, kcal: i32) -> Food {
        Food {
            name: name.into(),
            kcal,
            protein_g: 10.0,
            carbs_g: 0.0,
            fat_g: 0.0,
        }
    }

    #[test]
    fn recipes_are_checked() {
        let recipe = |name: &str, servings: i32, method: &str| NewRecipe {
            name: name.into(),
            servings,
            method: method.into(),
            foods: vec![plain_food(" Chicken ", 500)],
        };
        assert_eq!(
            check_recipe(&recipe(" Chicken pasta ", 2, " Cook it.\nServe. ")),
            Ok(("Chicken pasta", "Cook it.\nServe.", vec!["Chicken"]))
        );
        assert!(
            check_recipe(&recipe("Chicken pasta", 1, "")).is_ok(),
            "no method is fine"
        );
        assert!(
            check_recipe(&recipe(&"a".repeat(80), 50, "")).is_ok(),
            "80 characters, 50 servings"
        );
        for (bad, why) in [
            (recipe(" ", 2, ""), "no name"),
            (
                recipe(&"a".repeat(81), 2, ""),
                "a name too long for its servings to fit",
            ),
            (recipe("Pasta\nsoup", 2, ""), "a name on two lines"),
            (recipe("Chicken pasta", 0, ""), "no servings"),
            (recipe("Chicken pasta", 51, ""), "too many servings"),
            (
                recipe("Chicken pasta", 2, &"a".repeat(2001)),
                "a method too long",
            ),
            (
                recipe("Chicken pasta", 2, "Cook\u{202E}"),
                "a hidden character",
            ),
        ] {
            assert!(check_recipe(&bad).is_err(), "{why}");
        }
        let mut empty = recipe("Chicken pasta", 2, "");
        empty.foods.clear();
        assert!(check_recipe(&empty).is_err(), "no foods");
    }

    #[test]
    fn saved_meals_are_checked() {
        let meal = |name: &str, foods: Vec<Food>| NewSavedMeal {
            name: name.into(),
            foods,
        };
        assert_eq!(
            check_saved_meal(&meal(" Oats bowl ", vec![plain_food(" Oats ", 300)])),
            Ok(("Oats bowl", vec!["Oats"]))
        );
        assert!(
            check_saved_meal(&meal(" ", vec![plain_food("Oats", 300)])).is_err(),
            "no name"
        );
        assert!(
            check_saved_meal(&meal("Bowl\u{202E}", vec![plain_food("Oats", 300)])).is_err(),
            "bidi override in name"
        );
        assert!(check_saved_meal(&meal("Bowl", vec![])).is_err(), "no foods");
        assert!(
            check_saved_meal(&meal(
                "Bowl",
                (0..31).map(|_| plain_food("Oats", 1)).collect()
            ))
            .is_err(),
            "too many foods"
        );
        assert!(
            check_saved_meal(&meal("Bowl", vec![plain_food("Oats", -5)])).is_err(),
            "a food's calories are checked too"
        );
        assert!(
            check_saved_meal(&meal("Bowl", vec![plain_food("", 300)])).is_err(),
            "a food needs a name"
        );
    }

    fn blank() -> HealthProfile {
        HealthProfile {
            goal: None,
            birth_date: None,
            sex: None,
            height_cm: None,
            activity: None,
            kcal_target: None,
            protein_target_g: None,
            carbs_target_g: None,
            fat_target_g: None,
            weight_kg: None,
            today: None,
        }
    }

    #[test]
    fn profiles_are_checked() {
        assert!(check_profile(&blank()).is_ok(), "every field is optional");
        assert!(
            check_profile(&HealthProfile {
                goal: Some("shred".into()),
                ..blank()
            })
            .is_err(),
            "unknown goal"
        );
    }

    #[test]
    fn own_macros_come_all_three_or_none_and_make_a_sensible_target() {
        let macros = |protein, carbs, fat| HealthProfile {
            protein_target_g: protein,
            carbs_target_g: carbs,
            fat_target_g: fat,
            ..blank()
        };
        assert!(
            check_profile(&macros(Some(180), Some(250), Some(70))).is_ok(),
            "2,350 kcal"
        );
        assert!(
            check_profile(&macros(Some(180), None, None)).is_err(),
            "only protein"
        );
        assert!(
            check_profile(&macros(None, Some(250), Some(70))).is_err(),
            "no protein"
        );
        assert!(
            check_profile(&macros(Some(-1), Some(250), Some(70))).is_err(),
            "below 0 g"
        );
        assert!(
            check_profile(&macros(Some(1001), Some(0), Some(0))).is_err(),
            "over 1,000 g"
        );
        assert!(
            check_profile(&macros(Some(50), Some(50), Some(10))).is_err(),
            "490 kcal"
        );
    }
}
