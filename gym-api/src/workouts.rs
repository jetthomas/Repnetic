use std::collections::{HashMap, HashSet};

use axum::{
    Json,
    extract::{Path, Query},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, Utc};
use serde_json::{Value, json};
use tiberius::Row;
use tokio::sync::Semaphore;

use crate::coaching::duplicate;
use crate::extractors::{AuthUser, Member, PlusUser};
use crate::models::{
    BestLift, BestQuery, BodyWeight, DatedFood, DaysQuery, Export, ExportQuery, HeaviestSet,
    ImportQuery, Imported, Insights, InsightsQuery, LiftWeeks, LoggedExercise, LoggedSet,
    Measurement, MuscleSets, NewWorkout, NewWorkoutExercise, NewWorkouts, NextLift, PageQuery,
    ProgressPoint, Record, Water, WeekInsight, Workout, WorkoutDetail, YearLift, YearQuery,
    YearReview,
};
use crate::nutrition::{WEIGHT_KG, health_of, sane, to_food};
use crate::passwords::{fits, plain};
use crate::state::{
    ApiResult, Db, all_rows, allow, bad_request, batch, change_own, col, count_rows, internal,
    one_row, record,
};
use crate::text::{fill, t};

// The user ID comes from the token (AuthUser), never from the request body

// A workout's own columns plus how many sets were logged in it
const WORKOUT_COLS: &str = "w.Id, w.[Date], w.Name, w.Notes, w.DurationSec,
    (SELECT COUNT(*) FROM dbo.Sets s
     JOIN dbo.WorkoutExercises we ON we.Id = s.WorkoutExerciseId
     WHERE we.WorkoutId = w.Id) AS Sets";

// A set's estimated one-rep max (Epley: weight × (1 + reps / 30)), for PR alerts and the progress
// chart. 30e0 is a FLOAT literal, so Reps / 30e0 isn't integer division (8 / 30 would be 0).
// A bodyweight set's weight is the body weight plus the added weight
const EST_1RM: &str = "(s.WeightKg + ISNULL(s.BodyWeightKg, 0)) * (1 + s.Reps / 30e0)";
// A set's reps when nothing at all was lifted: no weight added and no body weight saved
const UNLOADED_REPS: &str = "CASE WHEN s.WeightKg + ISNULL(s.BodyWeightKg, 0) = 0 THEN s.Reps END";
// A working set: warm-ups don't count toward one-rep maxes or the muscle map
const WORKING_SET: &str = "(s.Type IS NULL OR s.Type <> 'warmup')";
// Sets in one workout, all exercises together (check_workout)
const MAX_SETS: usize = 300;
// Workouts, and rows of everything else, in one page of an export
const EXPORT_WORKOUTS: i32 = 200;
const EXPORT_ROWS: i32 = 5000;
// Exports built at once, all members together: a full page takes about 65 MB while it's built, so 20
// at a time took 1 GB. The rest wait their turn
pub static EXPORTS: Semaphore = Semaphore::const_new(2);
// Another member's workout answers this too, as if it didn't exist
const NO_WORKOUT: &str = "workouts.notFound";

fn to_workout(r: &Row) -> Workout {
    Workout {
        id: r.get("Id").unwrap_or_default(),
        name: r.get::<&str, _>("Name").unwrap_or_default().to_string(),
        date: r
            .get::<NaiveDateTime, _>("Date")
            .unwrap_or_default()
            .and_utc(),
        notes: r.get::<&str, _>("Notes").map(|s| s.to_string()),
        duration_sec: r.get("DurationSec"),
        sets: r.get("Sets").unwrap_or_default(),
    }
}

fn to_set(r: &Row) -> ApiResult<LoggedSet> {
    Ok(LoggedSet {
        weight_kg: col(r, "WeightKg")?,
        reps: col(r, "Reps")?,
        rir: r.get("Rir"),
        side: r.get::<&str, _>("Side").map(String::from),
        set_type: r.get::<&str, _>("Type").map(String::from),
        body_weight_kg: r.get("BodyWeightKg"),
    })
}

// crypto.randomUUID() in the browser: 36 characters of hex and dashes
pub fn is_client_id(c: &str) -> bool {
    c.len() == 36 && c.chars().all(|ch| ch.is_ascii_hexdigit() || ch == '-')
}

// For the ids that are optional, as older apps send none
pub fn check_client_id(c: Option<&str>) -> ApiResult<()> {
    if c.is_some_and(|c| !is_client_id(c)) {
        return Err(bad_request(t("app.badClientId")));
    }
    Ok(())
}

// What a set may hold, logged here or planned in a routine (check_routine)
pub const SET_KG: std::ops::RangeInclusive<f64> = 0.0..=1000.0;
pub const REPS: std::ops::RangeInclusive<i32> = 1..=1000;
pub const RIR: std::ops::RangeInclusive<i32> = 0..=10;
const SET_TYPES: [&str; 3] = ["warmup", "drop", "failure"]; // no type = a working set

// Checks a workout before it is saved; returns the trimmed name
pub fn check_workout(w: &NewWorkout) -> Result<&str, String> {
    // The Name column is NVARCHAR(200)
    let name = w.name.trim();
    if name.is_empty() || !fits(name, 200) {
        return Err(t("workouts.nameLength").into());
    }
    if !plain(name, false) || w.notes.as_deref().is_some_and(|n| !plain(n, true)) {
        return Err(t("workouts.hidden").into());
    }
    // Notes is NVARCHAR(MAX), so without a cap one account could fill the database's disk
    if w.notes.as_deref().is_some_and(|n| !fits(n, 2000)) {
        return Err(t("workouts.notesLength").into());
    }
    // SQL Server's datetime2 only holds years 1 to 9999, and one before 1970 is a typo (0202 for
    // 2026, or a CSV's "26" read as 1926) that would sink to the bottom of History. The website's
    // When box has the same floor (OLDEST in WorkoutScreen.jsx)
    if !(1970..=9999).contains(&w.date.year()) {
        return Err(t("workouts.tooOld").into());
    }
    // A future workout would stay at the top of History. An hour's leeway for a phone clock running fast
    if w.date > Utc::now() + chrono::Duration::hours(1) {
        return Err(t("workouts.future").into());
    }
    if w.client_id.as_deref().is_some_and(|c| !is_client_id(c)) {
        return Err(t("app.badClientId").into());
    }
    if w.duration_sec.is_some_and(|d| !(0..=86_400).contains(&d)) {
        return Err(t("workouts.duration").into());
    }
    // An exercise with no sets would hide last time's numbers: last_sets picks the newest one
    if w.exercises.is_empty() || w.exercises.iter().any(|e| e.sets.is_empty()) {
        return Err(t("workouts.empty").into());
    }
    // A total as well: 50 × 50 = 2500 sets a workout would let one account store millions of rows
    // and make one export build gigabytes. A real workout is about 30
    let total: usize = w.exercises.iter().map(|e| e.sets.len()).sum();
    if w.exercises.len() > 50 || w.exercises.iter().any(|e| e.sets.len() > 50) || total > MAX_SETS {
        return Err(fill("workouts.tooBig", &[("sets", &MAX_SETS)]));
    }
    // The column is NVARCHAR(500)
    if w.exercises
        .iter()
        .filter_map(|e| e.notes.as_deref())
        .any(|n| !plain(n, true) || !fits(n, 500))
    {
        return Err(t("workouts.exerciseNotes").into());
    }
    for s in w.exercises.iter().flat_map(|e| &e.sets) {
        // NaN fails every comparison, so this rejects it too
        if !SET_KG.contains(&s.weight_kg) {
            return Err(t("workouts.weight").into());
        }
        if !REPS.contains(&s.reps) {
            return Err(t("workouts.reps").into());
        }
        if s.rir.is_some_and(|r| !RIR.contains(&r)) {
            return Err(t("workouts.rir").into());
        }
        // The same range as a weigh-in (PUT /me/weights)
        if s.body_weight_kg.is_some_and(|b| !WEIGHT_KG.contains(&b)) {
            return Err(t("workouts.bodyWeight").into());
        }
        if s.side.as_deref().is_some_and(|x| x != "L" && x != "R") {
            return Err(t("app.badSide").into());
        }
        if s.set_type
            .as_deref()
            .is_some_and(|t| !SET_TYPES.contains(&t))
        {
            return Err(t("app.badSetType").into());
        }
    }
    Ok(name)
}

// History, 200 at a time, newest first; ?offset=200 is the next page. Id breaks ties between
// workouts saved with the same date, so a page never repeats or skips one
pub async fn list_workouts(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Vec<Workout>>> {
    workouts_of(&mut db, user_id, q.offset).await.map(Json)
}

// Their own list, and their PT's view of it (coaching.rs)
pub async fn workouts_of(
    db: &mut Db,
    user_id: i32,
    offset: Option<i32>,
) -> ApiResult<Vec<Workout>> {
    let offset = offset.unwrap_or(0).max(0);
    let rows = all_rows(
        db,
        &format!(
            "SELECT {WORKOUT_COLS} FROM dbo.Workouts w WHERE w.UserId = @P1
             ORDER BY w.[Date] DESC, w.Id DESC OFFSET @P2 ROWS FETCH NEXT 200 ROWS ONLY"
        ),
        &[&user_id, &offset],
    )
    .await?;
    Ok(rows.iter().map(to_workout).collect())
}

// When every one of the member's workouts started, for the streak and the week strip: all of them,
// not History's first page. At most 5000 (create_workout's cap)
pub async fn workout_days(
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<Json<Vec<DateTime<Utc>>>> {
    let rows = all_rows(
        &mut db,
        "SELECT [Date] FROM dbo.Workouts WHERE UserId = @P1",
        &[&user_id],
    )
    .await?;
    Ok(Json(
        rows.iter()
            .map(|r| col::<NaiveDateTime>(r, "Date").map(|d| d.and_utc()))
            .collect::<ApiResult<_>>()?,
    ))
}

// Every exercise in a workout or routine must be one this member can use: in the shared library or
// their own. An admin may have deleted one since it was picked, and another member's own exercise
// must not leak its name
pub async fn check_exercises(
    db: &mut Db,
    user_id: i32,
    exercise_ids: impl Iterator<Item = i32>,
) -> ApiResult<()> {
    let ids: HashSet<i32> = exercise_ids.collect();
    let id_list = format!(
        "[{}]",
        ids.iter()
            .map(|i| i.to_string())
            .collect::<Vec<_>>()
            .join(",")
    );
    let known = count_rows(
        db,
        "SELECT COUNT(*) FROM dbo.Exercises
         WHERE Id IN (SELECT CAST(value AS INT) FROM OPENJSON(@P1))
           AND (OwnerUserId IS NULL OR OwnerUserId = @P2)",
        &[&id_list, &user_id],
    )
    .await?;
    if known as usize != ids.len() {
        return Err(bad_request(t("workouts.exerciseGone")));
    }
    Ok(())
}

// Writes a workout's exercises and sets, in order; returns how many sets. The caller has the transaction open.
// Two statements however big the workout, not one INSERT per set (up to MAX_SETS round trips).
// NVARCHAR(MAX) in the WITH clauses so a value too long errors in the INSERT instead of being cut short
async fn insert_exercises(db: &mut Db, workout_id: i32, w: &NewWorkout) -> ApiResult<i32> {
    let exercises: Vec<Value> = w
        .exercises
        .iter()
        .enumerate()
        .map(|(i, e)| {
            json!({ "position": i, "exerciseId": e.exercise_id,
                    "withNext": e.superset_with_next, "notes": e.notes })
        })
        .collect();
    let sets: Vec<Value> = w
        .exercises
        .iter()
        .enumerate()
        .flat_map(|(i, e)| {
            e.sets.iter().enumerate().map(move |(j, s)| {
                json!({ "exercise": i, "position": j, "weightKg": s.weight_kg, "reps": s.reps,
                        "rir": s.rir, "side": s.side, "type": s.set_type,
                        "bodyWeightKg": s.body_weight_kg })
            })
        })
        .collect();
    let count = sets.len() as i32;
    // ORDER BY: the Ids follow the order, as one INSERT each did (last_sets takes the highest Id).
    // LOOP JOIN: checking many rows' foreign keys at once, SQL Server otherwise scans all of
    // dbo.Workouts, waits on another member's workout being saved, and the two deadlock
    db.execute(
        "DECLARE @we TABLE (Id INT, Position INT);
         INSERT INTO dbo.WorkoutExercises (WorkoutId, ExerciseId, Position, SupersetWithNext, Notes)
         OUTPUT INSERTED.Id, INSERTED.Position INTO @we
         SELECT @P1, ExerciseId, Position, WithNext, NULLIF(Notes, N'')
         FROM OPENJSON(@P2) WITH (Position INT '$.position', ExerciseId INT '$.exerciseId',
                                  WithNext BIT '$.withNext', Notes NVARCHAR(MAX) '$.notes')
         ORDER BY Position
         OPTION (LOOP JOIN);
         INSERT INTO dbo.Sets
             (WorkoutExerciseId, Position, WeightKg, Reps, Rir, Side, Type, BodyWeightKg)
         SELECT we.Id, s.Position, s.WeightKg, s.Reps, s.Rir, s.Side, s.Type, s.BodyWeightKg
         FROM OPENJSON(@P3) WITH (Exercise INT '$.exercise', Position INT '$.position',
                                  WeightKg FLOAT '$.weightKg', Reps INT '$.reps', Rir INT '$.rir',
                                  Side NVARCHAR(MAX) '$.side', Type NVARCHAR(MAX) '$.type',
                                  BodyWeightKg FLOAT '$.bodyWeightKg') s
         JOIN @we we ON we.Position = s.Exercise
         ORDER BY s.Exercise, s.Position
         OPTION (LOOP JOIN);",
        &[
            &workout_id,
            &Value::Array(exercises).to_string(),
            &Value::Array(sets).to_string(),
        ],
    )
    .await
    .map_err(internal)?;
    Ok(count)
}

// The workout this member already saved under this one's client_id, if any. When it was finished on
// another device too, `w` may hold sets the saved one lacks: they're added to it first
async fn saved_as(db: &mut Db, user_id: i32, w: &NewWorkout) -> ApiResult<Option<Workout>> {
    let Some(client_id) = &w.client_id else {
        return Ok(None);
    };
    let Some(row) = one_row(
        db,
        &format!(
            "SELECT {WORKOUT_COLS}, w.SaveId FROM dbo.Workouts w WHERE w.UserId = @P1 AND w.ClientId = @P2"
        ),
        &[&user_id, client_id],
    )
    .await?
    else {
        return Ok(None);
    };
    let saved = to_workout(&row);
    // The same Finish sent again, after an answer that never arrived: nothing in it is new, and what the
    // member has changed in the saved one since stays changed
    if w.save_id.is_none() || row.get::<&str, _>("SaveId") == w.save_id.as_deref() {
        return Ok(Some(saved));
    }
    add_missing_sets(db, user_id, saved, w).await.map(Some)
}

// Adds the sets of `w` that the saved copy of the same workout lacks, each to its exercise. The saved
// copy's name, date, length and notes stay
async fn add_missing_sets(
    db: &mut Db,
    user_id: i32,
    saved: Workout,
    w: &NewWorkout,
) -> ApiResult<Workout> {
    let id = saved.id;
    batch(db, "BEGIN TRANSACTION").await?;
    // Locked, so two copies arriving at once take turns: the second sees what the first added
    one_row(
        db,
        "SELECT Id FROM dbo.Workouts WITH (UPDLOCK) WHERE Id = @P1",
        &[&id],
    )
    .await?;
    let detail = workout_detail(db, user_id, id).await?;
    let Some(exercises) = with_missing_sets(detail.exercises, &w.exercises) else {
        batch(db, "COMMIT").await?;
        return Ok(detail.workout);
    };
    let both = NewWorkout {
        name: saved.name.clone(),
        date: saved.date,
        notes: saved.notes.clone(),
        client_id: None,
        save_id: None,
        duration_sec: saved.duration_sec,
        exercises,
    };
    // An early return closes the connection, which undoes the transaction
    check_workout(&both).map_err(bad_request)?;
    check_exercises(db, user_id, both.exercises.iter().map(|e| e.exercise_id)).await?;
    // The old sets go with their exercises (ON DELETE CASCADE)
    db.execute(
        "DELETE FROM dbo.WorkoutExercises WHERE WorkoutId = @P1",
        &[&id],
    )
    .await
    .map_err(internal)?;
    let sets = insert_exercises(db, id, &both).await?;
    batch(db, "COMMIT").await?;
    Ok(Workout { sets, ..saved })
}

// `saved` with the sets only `sent` has, or None when it has none. A set is known by what's in it: two
// alike in `sent` and one in `saved` is one missing
fn with_missing_sets(
    saved: Vec<LoggedExercise>,
    sent: &[NewWorkoutExercise],
) -> Option<Vec<NewWorkoutExercise>> {
    let mut out: Vec<NewWorkoutExercise> = saved.into_iter().map(Into::into).collect();
    // How many of `out` were saved, and which of those an exercise in `sent` is matched with already: the
    // same one can be in a workout twice
    let (known, mut taken) = (out.len(), HashSet::new());
    let mut more = false;
    for e in sent {
        let Some(at) =
            (0..known).find(|i| out[*i].exercise_id == e.exercise_id && taken.insert(*i))
        else {
            more = true;
            out.push(e.clone());
            continue;
        };
        let mut left = out[at].sets.clone();
        for s in &e.sets {
            match left.iter().position(|l| l == s) {
                Some(i) => {
                    left.remove(i);
                }
                None => {
                    more = true;
                    out[at].sets.push(s.clone());
                }
            }
        }
    }
    more.then_some(out)
}

pub async fn create_workout(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<ImportQuery>,
    Json(w): Json<NewWorkout>, // Json must be the last argument
) -> ApiResult<(StatusCode, Json<Workout>)> {
    let (status, saved) = save_workout(&mut db, user_id, w, q.import == Some(true)).await?;
    Ok((status, Json(saved)))
}

// Up to IMPORT_BATCH workouts from another app's CSV in one request, each saved as POST /workouts
// with ?import=true saves it. Stops at the first that fails, with that one's answer: the ones before
// it are saved, and sending the file again skips them (their clientIds)
pub async fn import_workouts(
    AuthUser(user_id, mut db): AuthUser,
    Json(batch_of): Json<NewWorkouts>,
) -> ApiResult<Json<Imported>> {
    if batch_of.workouts.len() > IMPORT_BATCH {
        return Err(bad_request(fill(
            "workouts.importBatch",
            &[("n", &IMPORT_BATCH)],
        )));
    }
    let mut saved = 0;
    for w in batch_of.workouts {
        save_workout(&mut db, user_id, w, true).await?;
        saved += 1;
    }
    Ok(Json(Imported { saved }))
}

pub const IMPORT_BATCH: usize = 25;

// Checks and saves one workout on a connection already tagged (authenticate): 201 with it, or 200 with
// the one saved before under its clientId
async fn save_workout(
    db: &mut Db,
    user_id: i32,
    w: NewWorkout,
    import: bool,
) -> ApiResult<(StatusCode, Workout)> {
    let name = check_workout(&w).map_err(bad_request)?.to_string();
    check_client_id(w.save_id.as_deref())?;
    // A phone that never heard our answer sends the workout again: give it the one already saved
    if let Some(saved) = saved_as(db, user_id, &w).await? {
        return Ok((StatusCode::OK, saved));
    }
    let count = count_rows(
        db,
        "SELECT COUNT(*) FROM dbo.Workouts WHERE UserId = @P1",
        &[&user_id],
    )
    .await?;
    if count >= 5000 {
        return Err(bad_request(t("workouts.limit")));
    }
    check_exercises(db, user_id, w.exercises.iter().map(|e| e.exercise_id)).await?;
    // 30 at once, then one more every 30 minutes: far more than anyone trains, but a script filling the
    // 5000 cap (1.5 million sets) takes months, not minutes. The outbox tries a 429 again later.
    // An import brings years of training at once, so it has its own 1000: a script calling it still
    // gets no more than that, then the same slow refill
    let (bucket, burst) = if import {
        ("imports", 1000)
    } else {
        ("workouts", 30)
    };
    if !allow(db, &format!("{bucket}:{user_id}"), 30 * 60, burst).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            t("workouts.manyAtOnce").into(),
        ));
    }

    // If anything fails before COMMIT, the connection closes and SQL Server undoes it all
    batch(db, "BEGIN TRANSACTION").await?;
    let date = w.date.naive_utc();
    // The error for a second copy can surface from either await, so both feed one match
    let inserted = match db
        .query(
            "INSERT INTO dbo.Workouts (UserId, [Date], Name, Notes, DurationSec, ClientId, SaveId)
             OUTPUT INSERTED.Id
             VALUES (@P1, @P2, @P3, NULLIF(@P4, N''), @P5, COALESCE(@P6, CONVERT(VARCHAR(36), NEWID())), @P7)",
            &[
                &user_id,
                &date,
                &name.as_str(),
                &w.notes,
                &w.duration_sec,
                &w.client_id,
                &w.save_id,
            ],
        )
        .await
    {
        Ok(stream) => stream.into_row().await,
        Err(e) => Err(e),
    };
    let id: i32 = match inserted {
        Ok(row) => row
            .and_then(|r| r.get(0))
            .ok_or_else(|| internal("insert returned no Id"))?,
        // Another copy, sent in the same instant, went in while this one waited
        Err(e) if duplicate(&e) => {
            batch(db, "ROLLBACK").await?;
            let saved = saved_as(db, user_id, &w).await?;
            return Ok((StatusCode::OK, saved.ok_or_else(|| internal(e))?));
        }
        Err(e) => return Err(internal(e)),
    };
    let sets = insert_exercises(db, id, &w).await?;
    record(db, user_id, "workout").await?;
    batch(db, "COMMIT").await?;
    let saved = Workout {
        id,
        name,
        date: w.date,
        notes: w.notes,
        duration_sec: w.duration_sec,
        sets,
    };
    Ok((StatusCode::CREATED, saved))
}

// Replaces a saved workout's name, date, length, exercises and sets: fixing a typo, or a set
// logged against the wrong exercise. Its ClientId stays, so a resent first save still finds it
pub async fn update_workout(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
    Json(w): Json<NewWorkout>, // Json must be the last argument
) -> ApiResult<Json<Workout>> {
    let name = check_workout(&w).map_err(bad_request)?;
    check_exercises(&mut db, user_id, w.exercises.iter().map(|e| e.exercise_id)).await?;
    // Same as create: an early return closes the connection, which undoes the transaction
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // No notes sent = an app from before notes, so the saved ones stay; "" clears them
    change_own(
        &mut db,
        "UPDATE dbo.Workouts SET [Date] = @P3, Name = @P4,
            Notes = CASE WHEN @P5 IS NULL THEN Notes ELSE NULLIF(@P5, N'') END, DurationSec = @P6
         WHERE Id = @P1 AND UserId = @P2",
        &[
            &id,
            &user_id,
            &w.date.naive_utc(),
            &name,
            &w.notes,
            &w.duration_sec,
        ],
        t(NO_WORKOUT),
    )
    .await?;
    // The old sets go with their exercises (ON DELETE CASCADE)
    db.execute(
        "DELETE FROM dbo.WorkoutExercises WHERE WorkoutId = @P1",
        &[&id],
    )
    .await
    .map_err(internal)?;
    let sets = insert_exercises(&mut db, id, &w).await?;
    batch(&mut db, "COMMIT").await?;
    Ok(Json(Workout {
        id,
        name: name.to_string(),
        date: w.date,
        notes: w.notes,
        duration_sec: w.duration_sec,
        sets,
    }))
}

pub async fn delete_workout(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    // If anything fails before COMMIT, the connection closes and SQL Server undoes it all
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // Its exercises and sets cascade
    change_own(
        &mut db,
        "DELETE FROM dbo.Workouts WHERE Id = @P1 AND UserId = @P2",
        &[&id, &user_id],
        t(NO_WORKOUT),
    )
    .await?;
    // Admin's member list counts workouts from these records (it can't read dbo.Workouts:
    // row-level security), so it takes this one off
    record(&mut db, user_id, "workout_deleted").await?;
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_workout(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<Json<WorkoutDetail>> {
    Ok(Json(workout_detail(&mut db, user_id, id).await?))
}

// Every set of a workout's exercises, one row each, with its exercise; the caller adds WHERE and ORDER BY
const SET_COLS: &str =
    "we.WorkoutId, we.Id AS WeId, we.ExerciseId, we.SupersetWithNext, we.Notes, e.Name, e.Equipment,
        s.WeightKg, s.Reps, s.Rir, s.Side, s.Type, s.BodyWeightKg
     FROM dbo.WorkoutExercises we
     JOIN dbo.Exercises e ON e.Id = we.ExerciseId
     JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id";

// SET_COLS rows, in order, as exercises each with its sets: rows for the same exercise arrive together
fn to_exercises<'a>(rows: impl Iterator<Item = &'a Row>) -> ApiResult<Vec<LoggedExercise>> {
    let mut exercises: Vec<LoggedExercise> = Vec::new();
    let mut last_we = None;
    for r in rows {
        let we_id: i32 = col(r, "WeId")?;
        if last_we != Some(we_id) {
            last_we = Some(we_id);
            exercises.push(LoggedExercise {
                exercise_id: col(r, "ExerciseId")?,
                name: col::<&str>(r, "Name")?.to_string(),
                equipment: r.get::<&str, _>("Equipment").map(String::from),
                sets: vec![],
                superset_with_next: col(r, "SupersetWithNext")?,
                notes: r.get::<&str, _>("Notes").map(String::from),
            });
        }
        if let Some(e) = exercises.last_mut() {
            e.sets.push(to_set(r)?);
        }
    }
    Ok(exercises)
}

// One of the member's workouts with every set (get_workout, and their PT's view of it)
pub async fn workout_detail(db: &mut Db, user_id: i32, id: i32) -> ApiResult<WorkoutDetail> {
    let workout = one_row(
        db,
        &format!("SELECT {WORKOUT_COLS} FROM dbo.Workouts w WHERE w.Id = @P1 AND w.UserId = @P2"),
        &[&id, &user_id],
    )
    .await?
    .as_ref()
    .map(to_workout)
    .ok_or((StatusCode::NOT_FOUND, t(NO_WORKOUT).to_string()))?;
    // WorkoutExercises and Sets have no UserId of their own: the workout above was already checked as this member's
    let rows = all_rows(
        db,
        &format!("SELECT {SET_COLS} WHERE we.WorkoutId = @P1 ORDER BY we.Position, s.Position"),
        &[&id],
    )
    .await?;
    let exercises = to_exercises(rows.iter())?;
    Ok(WorkoutDetail { workout, exercises })
}

// Everything the member has logged, saved as a file from the Account screen: every workout with its
// sets, every food, every weigh-in, each day's water and every body measurement. A page at a time,
// newest page first and oldest first within it, as a page's sets are all held in memory. An app from
// before pages asks for none, and gets the newest
pub async fn export_data(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<ExportQuery>,
) -> ApiResult<Response> {
    if !(0..=10_000).contains(&q.page) {
        return Err(bad_request(t("workouts.noPage")));
    }
    let _slot = EXPORTS.acquire().await.map_err(internal)?;
    let (skip, skip_rows) = (q.page * EXPORT_WORKOUTS, q.page * EXPORT_ROWS);
    let pages = if q.count {
        let counts = all_rows(
            &mut db,
            &format!(
                "SELECT CAST(MAX(p.Pages) AS int) AS Pages FROM (
                   SELECT CEILING(COUNT(*) / {EXPORT_WORKOUTS}.0) AS Pages
                   FROM dbo.Workouts WHERE UserId = @P1
                   UNION ALL SELECT CEILING(COUNT(*) / {EXPORT_ROWS}.0)
                   FROM dbo.FoodEntries WHERE UserId = @P1
                   UNION ALL SELECT CEILING(COUNT(*) / {EXPORT_ROWS}.0)
                   FROM dbo.BodyWeights WHERE UserId = @P1
                   UNION ALL SELECT CEILING(COUNT(*) / {EXPORT_ROWS}.0)
                   FROM dbo.WaterIntake WHERE UserId = @P1 AND Ml > 0
                   UNION ALL SELECT CEILING(COUNT(*) / {EXPORT_ROWS}.0)
                   FROM dbo.BodyMeasurements WHERE UserId = @P1
                 ) p"
            ),
            &[&user_id],
        )
        .await?;
        Some(col::<i32>(&counts[0], "Pages")?.max(1))
    } else {
        None
    };
    // Two queries however many there are: the workouts, then every set of them
    let page = format!(
        "SELECT Id FROM dbo.Workouts WHERE UserId = @P1
           ORDER BY [Date] DESC, Id DESC OFFSET @P2 ROWS FETCH NEXT {EXPORT_WORKOUTS} ROWS ONLY"
    );
    let found = all_rows(
        &mut db,
        &format!(
            "SELECT {WORKOUT_COLS} FROM dbo.Workouts w WHERE w.Id IN ({page})
             ORDER BY w.[Date], w.Id"
        ),
        &[&user_id, &skip],
    )
    .await?;
    let sets = all_rows(
        &mut db,
        &format!(
            "SELECT {SET_COLS} WHERE we.WorkoutId IN ({page})
             ORDER BY we.WorkoutId, we.Position, s.Position"
        ),
        &[&user_id, &skip],
    )
    .await?;
    let mut by_workout: HashMap<i32, Vec<&Row>> = HashMap::new();
    for r in &sets {
        by_workout.entry(col(r, "WorkoutId")?).or_default().push(r);
    }
    let mut workouts = Vec::new();
    for w in &found {
        let workout = to_workout(w);
        let rows = by_workout.remove(&workout.id).unwrap_or_default();
        let exercises = to_exercises(rows.into_iter())?;
        workouts.push(WorkoutDetail { workout, exercises });
    }
    let food: Vec<DatedFood> = all_rows(
        &mut db,
        &format!(
            "SELECT [Date], Meal, Name, Kcal, ProteinG, CarbsG, FatG FROM (
               SELECT Id, [Date], Meal, Name, Kcal, ProteinG, CarbsG, FatG FROM dbo.FoodEntries
               WHERE UserId = @P1
               ORDER BY [Date] DESC, Id DESC OFFSET @P2 ROWS FETCH NEXT {EXPORT_ROWS} ROWS ONLY
             ) p ORDER BY [Date], Id"
        ),
        &[&user_id, &skip_rows],
    )
    .await?
    .iter()
    .map(|r| -> ApiResult<DatedFood> {
        Ok(DatedFood {
            date: col(r, "Date")?,
            meal: col::<&str>(r, "Meal")?.to_string(),
            food: to_food(r)?,
        })
    })
    .collect::<ApiResult<_>>()?;
    let body_weights: Vec<BodyWeight> = all_rows(
        &mut db,
        &format!(
            "SELECT [Date], Kg FROM (
               SELECT [Date], Kg FROM dbo.BodyWeights
               WHERE UserId = @P1
               ORDER BY [Date] DESC OFFSET @P2 ROWS FETCH NEXT {EXPORT_ROWS} ROWS ONLY
             ) p ORDER BY [Date]"
        ),
        &[&user_id, &skip_rows],
    )
    .await?
    .iter()
    .map(|r| -> ApiResult<BodyWeight> {
        Ok(BodyWeight {
            date: col(r, "Date")?,
            kg: col(r, "Kg")?,
        })
    })
    .collect::<ApiResult<_>>()?;
    // A day taken back down to 0 is still a row; it's left out like a day with none
    let water: Vec<Water> = all_rows(
        &mut db,
        &format!(
            "SELECT [Date], Ml FROM (
               SELECT [Date], Ml FROM dbo.WaterIntake
               WHERE UserId = @P1 AND Ml > 0
               ORDER BY [Date] DESC OFFSET @P2 ROWS FETCH NEXT {EXPORT_ROWS} ROWS ONLY
             ) p ORDER BY [Date]"
        ),
        &[&user_id, &skip_rows],
    )
    .await?
    .iter()
    .map(|r| -> ApiResult<Water> {
        Ok(Water {
            date: col(r, "Date")?,
            ml: col(r, "Ml")?,
        })
    })
    .collect::<ApiResult<_>>()?;
    let measurements: Vec<Measurement> = all_rows(
        &mut db,
        &format!(
            "SELECT [Date], Part, Cm FROM (
               SELECT [Date], Part, Cm FROM dbo.BodyMeasurements
               WHERE UserId = @P1
               ORDER BY [Date] DESC, Part DESC OFFSET @P2 ROWS FETCH NEXT {EXPORT_ROWS} ROWS ONLY
             ) p ORDER BY [Date], Part"
        ),
        &[&user_id, &skip_rows],
    )
    .await?
    .iter()
    .map(|r| -> ApiResult<Measurement> {
        Ok(Measurement {
            date: col(r, "Date")?,
            part: col::<&str>(r, "Part")?.to_string(),
            cm: col(r, "Cm")?,
        })
    })
    .collect::<ApiResult<_>>()?;
    // A full page of anything: ask again for the rest
    let more = workouts.len() == EXPORT_WORKOUTS as usize
        || [
            food.len(),
            body_weights.len(),
            water.len(),
            measurements.len(),
        ]
        .contains(&(EXPORT_ROWS as usize));
    Ok(Json(Export {
        more,
        pages,
        workouts,
        food,
        body_weights,
        water,
        measurements,
    })
    // Written out here, while it still has its turn
    .into_response())
}

// The 10 exercises the member logged most recently, newest first, each once: the exercise picker
// lists them above A to Z, as most people repeat the same few
pub async fn recent_exercises(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Vec<i32>>> {
    let rows = all_rows(
        &mut db,
        "SELECT TOP 10 we.ExerciseId FROM dbo.WorkoutExercises we
         JOIN dbo.Workouts w ON w.Id = we.WorkoutId
         WHERE w.UserId = @P1
         GROUP BY we.ExerciseId
         ORDER BY MAX(w.[Date]) DESC, MAX(we.Id) DESC",
        &[&user_id],
    )
    .await?;
    Ok(Json(
        rows.iter()
            .map(|r| col(r, "ExerciseId"))
            .collect::<ApiResult<_>>()?,
    ))
}

// The sets from the last time this member did an exercise: the grey "previous" column. Only for phone
// apps from before best_lift sent them too
pub async fn last_sets(
    AuthUser(user_id, mut db): AuthUser,
    Path(exercise_id): Path<i32>,
) -> ApiResult<Json<Vec<LoggedSet>>> {
    Ok(Json(previous_sets(&mut db, user_id, exercise_id).await?))
}

// last_sets' sets, which best_lift also reads. The connection must be tagged (authenticate)
async fn previous_sets(db: &mut Db, user_id: i32, exercise_id: i32) -> ApiResult<Vec<LoggedSet>> {
    let rows = all_rows(
        db,
        "SELECT s.WeightKg, s.Reps, s.Rir, s.Side, s.Type, s.BodyWeightKg FROM dbo.Sets s
         WHERE s.WorkoutExerciseId = (
            SELECT TOP 1 we.Id FROM dbo.WorkoutExercises we
            JOIN dbo.Workouts w ON w.Id = we.WorkoutId
            WHERE w.UserId = @P1 AND we.ExerciseId = @P2
            ORDER BY w.[Date] DESC, we.Id DESC)
         ORDER BY s.Position",
        &[&user_id, &exercise_id],
    )
    .await?;
    rows.iter().map(to_set).collect()
}

// Plus: the weight to try today, from last time's sets, as Boostcamp's auto progression does. Up from
// the heaviest working set when every one reached the target reps (the routine's, else the first
// set's) and none was all-out (RIR 0, or marked as to failure). None = no working sets last time.
// Here and not in the app, so Plus decides it and a changed app can't
pub fn next_lift(previous: &[LoggedSet], target_reps: Option<i32>) -> Option<NextLift> {
    let working: Vec<&LoggedSet> = previous
        .iter()
        .filter(|s| s.set_type.as_deref() != Some("warmup"))
        .collect();
    let target = target_reps.unwrap_or(working.first()?.reps);
    let hard = working
        .iter()
        .any(|s| s.rir == Some(0) || s.set_type.as_deref() == Some("failure"));
    Some(NextLift {
        top_kg: working.iter().map(|s| s.weight_kg).fold(0.0, f64::max),
        up: !hard && working.iter().all(|s| s.reps >= target),
    })
}

// The member's best estimated one-rep max on an exercise so far (EST_1RM), and the most reps in a
// set with no weight at all (no added weight and no body weight saved), from working sets only. The workout screen calls a set that beats one a PR.
// Plus members also get `next` (next_lift). Everyone gets last time's sets too, so adding an exercise
// is one call for all its numbers
pub async fn best_lift(
    Member(user_id, plus, mut db): Member,
    Path(exercise_id): Path<i32>,
    Query(q): Query<BestQuery>,
) -> ApiResult<Json<BestLift>> {
    let row = one_row(
        &mut db,
        &format!(
            "SELECT MAX({EST_1RM}) AS Best,
                MAX({UNLOADED_REPS}) AS BodyweightReps
         FROM dbo.Workouts w
         JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
         JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
         WHERE w.UserId = @P1 AND we.ExerciseId = @P2 AND {WORKING_SET}"
        ),
        &[&user_id, &exercise_id],
    )
    .await?;
    let previous = previous_sets(&mut db, user_id, exercise_id).await?;
    let next = if plus {
        next_lift(&previous, q.reps)
    } else {
        None
    };
    Ok(Json(BestLift {
        e1rm_kg: row.as_ref().and_then(|r| r.get("Best")),
        bodyweight_reps: row.as_ref().and_then(|r| r.get("BodyweightReps")),
        next,
        previous,
    }))
}

// How many sets hit each muscle lately, for the muscle map. Muscles with none are left out
pub async fn muscle_sets(
    Member(user_id, plus, mut db): Member,
    Query(q): Query<DaysQuery>,
) -> ApiResult<Json<Vec<MuscleSets>>> {
    // Free members can look back 30 days, Plus a year (musclemap.jsx offers the same)
    let days = q.days.unwrap_or(30).clamp(1, if plus { 365 } else { 30 });
    let since = Utc::now().naive_utc() - Duration::days(days.into());
    sets_by_muscle(&mut db, user_id, since, None)
        .await
        .map(Json)
}

// Working sets for each muscle, from `from` until `to` (None = up to now), most first
async fn sets_by_muscle(
    db: &mut Db,
    user_id: i32,
    from: NaiveDateTime,
    to: Option<NaiveDateTime>,
) -> ApiResult<Vec<MuscleSets>> {
    let rows = all_rows(
        db,
        // 1e0 and 5e-1 are FLOAT literals, so the sum comes back as a float, not a DECIMAL.
        // One side of a unilateral set is half a set, so L + R counts once
        &format!(
            "SELECT m.Muscle, SUM(CASE WHEN m.Role = 'primary' THEN 1e0 ELSE 5e-1 END
                * CASE WHEN s.Side IS NULL THEN 1e0 ELSE 5e-1 END) AS Sets
         FROM dbo.Workouts w
         JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
         JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
         JOIN dbo.ExerciseMuscles m ON m.ExerciseId = we.ExerciseId
         WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND (@P3 IS NULL OR w.[Date] < @P3)
           AND {WORKING_SET}
         GROUP BY m.Muscle
         ORDER BY Sets DESC, m.Muscle"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    rows.iter()
        .map(|r| {
            Ok(MuscleSets {
                muscle: col::<&str>(r, "Muscle")?.to_string(),
                sets: col(r, "Sets")?,
            })
        })
        .collect()
}

// Weeks of food and training the What's working card looks back over
const INSIGHT_WEEKS: i32 = 16;

// The member's food next to their training, a week at a time (Monday to Sunday), for the What's working
// card. The patterns are Plus; a free member gets only what counts their weeks: days of food and workouts
pub async fn insights(
    Member(user_id, plus, mut db): Member,
    Query(q): Query<InsightsQuery>,
) -> ApiResult<Json<Insights>> {
    // Food has the member's own date, but a workout has when it began in UTC.
    // shortcut: today's offset for all 16 weeks, so a workout within an hour of a Sunday's midnight can
    // land a week out across a clock change; send the time zone's name if that ever matters
    let offset = q.offset.unwrap_or(0).clamp(-14 * 60, 14 * 60);
    let today = (Utc::now().naive_utc() + Duration::minutes(offset.into())).date();
    let monday = today - Duration::days(today.weekday().num_days_from_monday().into());
    let start = monday - Duration::weeks((INSIGHT_WEEKS - 1).into());
    let end = monday + Duration::weeks(1);
    let mut weeks: Vec<WeekInsight> = (0..INSIGHT_WEEKS)
        .map(|i| WeekInsight {
            week: start + Duration::weeks(i.into()),
            food_days: 0,
            workouts: 0,
            avg_kcal: None,
            avg_protein_g: None,
            sets: plus.then_some(0.0),
        })
        .collect();

    let food = all_rows(
        &mut db,
        "SELECT DATEDIFF(day, @P2, [Date]) / 7 AS Wk, COUNT(DISTINCT [Date]) AS Days,
            SUM(CAST(Kcal AS FLOAT)) AS Kcal, SUM(ProteinG) AS ProteinG
         FROM dbo.FoodEntries
         WHERE UserId = @P1 AND [Date] >= @P2 AND [Date] < @P3
         GROUP BY DATEDIFF(day, @P2, [Date]) / 7",
        &[&user_id, &start, &end],
    )
    .await?;
    for r in &food {
        let week = &mut weeks[col::<i32>(r, "Wk")? as usize];
        week.food_days = col(r, "Days")?;
        if plus {
            let days = f64::from(week.food_days);
            week.avg_kcal = Some(col::<f64>(r, "Kcal")? / days);
            week.avg_protein_g = Some(col::<f64>(r, "ProteinG")? / days);
        }
    }

    // When the first week starts and the last one ends, in UTC like Workouts.[Date]
    let utc = |day: NaiveDate| day.and_time(NaiveTime::MIN) - Duration::minutes(offset.into());
    let (from, to) = (utc(start), utc(end));
    let trained = all_rows(
        &mut db,
        // One side of a unilateral set is half a set, as on the muscle map
        &format!(
            "SELECT DATEDIFF(minute, @P2, w.[Date]) / 10080 AS Wk, COUNT(DISTINCT w.Id) AS Workouts,
                SUM(CASE WHEN s.Id IS NULL THEN 0e0 WHEN s.Side IS NULL THEN 1e0 ELSE 5e-1 END) AS Sets
             FROM dbo.Workouts w
             LEFT JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
             LEFT JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id AND {WORKING_SET}
             WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND w.[Date] < @P3
             GROUP BY DATEDIFF(minute, @P2, w.[Date]) / 10080"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    for r in &trained {
        let week = &mut weeks[col::<i32>(r, "Wk")? as usize];
        week.workouts = col(r, "Workouts")?;
        if plus {
            week.sets = Some(col(r, "Sets")?);
        }
    }
    if !plus {
        return Ok(Json(Insights {
            weeks,
            lifts: None,
            profile: None,
        }));
    }

    // Most done first. An exercise never done with a weight has no one-rep max to follow
    let bests = all_rows(
        &mut db,
        &format!(
            "WITH Lifts AS (
                SELECT TOP 5 we.ExerciseId, COUNT(DISTINCT w.Id) AS Workouts
                FROM dbo.Workouts w
                JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
                JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
                WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND w.[Date] < @P3 AND {WORKING_SET}
                GROUP BY we.ExerciseId
                HAVING MAX({EST_1RM}) > 0
                ORDER BY COUNT(DISTINCT w.Id) DESC, we.ExerciseId
             )
             SELECT l.ExerciseId, e.Name, DATEDIFF(minute, @P2, w.[Date]) / 10080 AS Wk,
                MAX({EST_1RM}) AS Est1rm
             FROM Lifts l
             JOIN dbo.Exercises e ON e.Id = l.ExerciseId
             JOIN dbo.WorkoutExercises we ON we.ExerciseId = l.ExerciseId
             JOIN dbo.Workouts w ON w.Id = we.WorkoutId
             JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
             WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND w.[Date] < @P3 AND {WORKING_SET}
             GROUP BY l.Workouts, l.ExerciseId, e.Name, DATEDIFF(minute, @P2, w.[Date]) / 10080
             ORDER BY l.Workouts DESC, l.ExerciseId"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    let mut lifts: Vec<LiftWeeks> = Vec::new();
    let mut last = None;
    for r in &bests {
        let id: i32 = col(r, "ExerciseId")?;
        if last != Some(id) {
            last = Some(id);
            lifts.push(LiftWeeks {
                name: col::<&str>(r, "Name")?.to_string(),
                est_1rm_kg: vec![None; weeks.len()],
            });
        }
        if let Some(lift) = lifts.last_mut() {
            lift.est_1rm_kg[col::<i32>(r, "Wk")? as usize] = Some(col(r, "Est1rm")?);
        }
    }
    Ok(Json(Insights {
        weeks,
        lifts: Some(lifts),
        profile: health_of(&mut db, user_id).await?,
    }))
}

// Plus: the best estimated one-rep max (EST_1RM) for an exercise in each of the last 50 workouts that had it
pub async fn exercise_progress(
    PlusUser(user_id, mut db): PlusUser,
    Path(exercise_id): Path<i32>,
) -> ApiResult<Json<Vec<ProgressPoint>>> {
    let rows = all_rows(
        &mut db,
        // One point per workout, with when it began: the app labels its day in the member's own time zone
        &format!(
            "SELECT TOP 50 w.[Date] AS At,
                MAX({EST_1RM}) AS Est1rm,
                MAX(CASE WHEN s.WeightKg = 0 THEN s.Reps END) AS Reps
         FROM dbo.Workouts w
         JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
         JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
         WHERE w.UserId = @P1 AND we.ExerciseId = @P2 AND {WORKING_SET}
         GROUP BY w.Id, w.[Date]
         ORDER BY w.[Date] DESC, w.Id DESC"
        ),
        &[&user_id, &exercise_id],
    )
    .await?;
    // Newest 50 were picked above; the chart reads oldest first
    let mut out = Vec::new();
    for r in rows.iter().rev() {
        out.push(ProgressPoint {
            at: col::<NaiveDateTime>(r, "At")?.and_utc(),
            est_1rm_kg: col(r, "Est1rm")?,
            reps: r.get("Reps"),
        });
    }
    Ok(Json(out))
}

// The member's best on every exercise they've done, newest first. Free: only its chart
// (exercise_progress) is Plus. Each exercise's working sets are ranked three ways, and the first of
// each is kept: by one-rep max, by reps with no weight added, by weight. A record repeated later
// keeps the day it was first done, as only beating it is a PR
pub async fn records(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Vec<Record>>> {
    let rows = all_rows(
        &mut db,
        &format!(
            "WITH Ranked AS (
                SELECT we.ExerciseId, w.[Date] AS At, s.WeightKg, s.Reps, {EST_1RM} AS Est1rm,
                    MIN(w.[Date]) OVER (PARTITION BY we.ExerciseId) AS FirstAt,
                    ROW_NUMBER() OVER (PARTITION BY we.ExerciseId
                        ORDER BY {EST_1RM} DESC, s.Reps DESC, w.[Date]) AS ByEst,
                    ROW_NUMBER() OVER (PARTITION BY we.ExerciseId
                        ORDER BY CASE WHEN s.WeightKg = 0 THEN s.Reps END DESC, w.[Date]) AS ByReps,
                    ROW_NUMBER() OVER (PARTITION BY we.ExerciseId
                        ORDER BY s.WeightKg DESC, s.Reps DESC, w.[Date]) AS ByWeight
                FROM dbo.Workouts w
                JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
                JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
                WHERE w.UserId = @P1 AND {WORKING_SET}
             )
             SELECT r.ExerciseId, e.Name, e.Equipment, MIN(r.FirstAt) AS FirstAt,
                MAX(CASE WHEN r.ByEst = 1 THEN r.WeightKg END) AS BestKg,
                MAX(CASE WHEN r.ByEst = 1 THEN r.Est1rm END) AS Est1rm,
                MAX(CASE WHEN r.ByEst = 1 THEN r.At END) AS BestAt,
                MAX(CASE WHEN r.ByReps = 1 THEN r.Reps END) AS MostReps,
                MAX(CASE WHEN r.ByReps = 1 THEN r.At END) AS RepsAt,
                MAX(CASE WHEN r.ByWeight = 1 THEN r.WeightKg END) AS HeavyKg,
                MAX(CASE WHEN r.ByWeight = 1 THEN r.Reps END) AS HeavyReps,
                MAX(CASE WHEN r.ByWeight = 1 THEN r.At END) AS HeavyAt
             FROM Ranked r
             JOIN dbo.Exercises e ON e.Id = r.ExerciseId
             WHERE 1 IN (r.ByEst, r.ByReps, r.ByWeight)
             GROUP BY r.ExerciseId, e.Name, e.Equipment
             ORDER BY e.Name"
        ),
        &[&user_id],
    )
    .await?;
    let at = |r: &Row, name: &str| Ok(col::<NaiveDateTime>(r, name)?.and_utc());
    let mut out = Vec::new();
    for r in &rows {
        // The best set was the member alone: its record is its reps
        let by_reps = col::<f64>(r, "BestKg")? == 0.0;
        let record_at = at(r, if by_reps { "RepsAt" } else { "BestAt" })?;
        let weight_kg: f64 = col(r, "HeavyKg")?;
        out.push(Record {
            exercise_id: col(r, "ExerciseId")?,
            name: col::<&str>(r, "Name")?.to_string(),
            equipment: r.get::<&str, _>("Equipment").map(String::from),
            at: record_at,
            est_1rm_kg: if by_reps {
                None
            } else {
                Some(col(r, "Est1rm")?)
            },
            reps: if by_reps {
                Some(col(r, "MostReps")?)
            } else {
                None
            },
            beat_earlier: at(r, "FirstAt")? < record_at,
            heaviest: if weight_kg > 0.0 {
                Some(HeaviestSet {
                    weight_kg,
                    reps: col(r, "HeavyReps")?,
                    at: at(r, "HeavyAt")?,
                })
            } else {
                None
            },
        });
    }
    // By name within a day's workout, as sorting keeps the order of equals
    out.sort_by_key(|r| std::cmp::Reverse(r.at));
    Ok(Json(out))
}

// The member's year in one picture. Free. The app sends when its year starts and ends on the member's
// own clock, and gets back when each workout began, to put on their own days. Warm-ups never count
pub async fn year_review(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<YearQuery>,
) -> ApiResult<Json<YearReview>> {
    // A leap year, and a day for the clocks
    if !sane(q.from.date_naive())
        || !sane(q.to.date_naive())
        || q.to <= q.from
        || q.to - q.from > Duration::days(367)
    {
        return Err(bad_request(t("workouts.oneYear")));
    }
    let (from, to) = (q.from.naive_utc(), q.to.naive_utc());
    let workouts = all_rows(
        &mut db,
        "SELECT [Date], DurationSec FROM dbo.Workouts
         WHERE UserId = @P1 AND [Date] >= @P2 AND [Date] < @P3",
        &[&user_id, &from, &to],
    )
    .await?;
    let volume = one_row(
        &mut db,
        &format!(
            "SELECT SUM((s.WeightKg + ISNULL(s.BodyWeightKg, 0)) * s.Reps) AS VolumeKg
             FROM dbo.Workouts w
             JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
             JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
             WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND w.[Date] < @P3 AND {WORKING_SET}"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    // The workouts with a PR, by the alert's rules (isPr in progression.js): it beat every workout
    // before it, this year's or not, so a first time is none. EstBefore = 0: only ever done with no
    // body weight saved, so there's no one-rep max to beat either
    let records = all_rows(
        &mut db,
        &format!(
            "WITH Bests AS (
                SELECT we.ExerciseId, w.Id, w.[Date] AS At, MAX({EST_1RM}) AS Est,
                    MAX({UNLOADED_REPS}) AS Reps
                FROM dbo.Workouts w
                JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
                JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
                WHERE w.UserId = @P1 AND w.[Date] < @P3 AND {WORKING_SET}
                GROUP BY we.ExerciseId, w.Id, w.[Date]
             ), Beaten AS (
                SELECT At, Est, Reps,
                    MAX(Est) OVER (PARTITION BY ExerciseId ORDER BY At, Id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS EstBefore,
                    MAX(Reps) OVER (PARTITION BY ExerciseId ORDER BY At, Id
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS RepsBefore
                FROM Bests
             )
             SELECT DISTINCT At FROM Beaten
             WHERE At >= @P2 AND ((EstBefore > 0 AND Est > EstBefore) OR Reps > RepsBefore)"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    // As on the Personal records card: an exercise whose best set was the member alone goes by its
    // reps there, so it has no weight to show here
    let lifts = all_rows(
        &mut db,
        &format!(
            "WITH Ranked AS (
                SELECT we.ExerciseId, s.WeightKg, {EST_1RM} AS Est1rm,
                    ROW_NUMBER() OVER (PARTITION BY we.ExerciseId
                        ORDER BY {EST_1RM} DESC, s.Reps DESC, w.[Date]) AS ByEst
                FROM dbo.Workouts w
                JOIN dbo.WorkoutExercises we ON we.WorkoutId = w.Id
                JOIN dbo.Sets s ON s.WorkoutExerciseId = we.Id
                WHERE w.UserId = @P1 AND w.[Date] >= @P2 AND w.[Date] < @P3 AND {WORKING_SET}
             )
             SELECT TOP 3 e.Name, r.Est1rm FROM Ranked r
             JOIN dbo.Exercises e ON e.Id = r.ExerciseId
             WHERE r.ByEst = 1 AND r.WeightKg > 0
             ORDER BY r.Est1rm DESC, e.Name"
        ),
        &[&user_id, &from, &to],
    )
    .await?;
    let muscles = sets_by_muscle(&mut db, user_id, from, Some(to)).await?;
    let times = |rows: &[Row], name: &str| {
        rows.iter()
            .map(|r| Ok(col::<NaiveDateTime>(r, name)?.and_utc()))
            .collect::<ApiResult<Vec<_>>>()
    };
    Ok(Json(YearReview {
        workouts: times(&workouts, "Date")?,
        records: times(&records, "At")?,
        duration_sec: workouts
            .iter()
            .filter_map(|r| r.get::<i32, _>("DurationSec"))
            .map(i64::from)
            .sum(),
        volume_kg: volume.and_then(|r| r.get("VolumeKg")).unwrap_or(0.0),
        lifts: lifts
            .iter()
            .map(|r| {
                Ok(YearLift {
                    name: col::<&str>(r, "Name")?.to_string(),
                    est_1rm_kg: col(r, "Est1rm")?,
                })
            })
            .collect::<ApiResult<_>>()?,
        muscle: muscles.into_iter().next().map(|m| m.muscle),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{NewSet, NewWorkoutExercise};

    fn workout(weight_kg: f64, reps: i32, client_id: Option<&str>) -> NewWorkout {
        NewWorkout {
            name: " Push day ".into(),
            date: chrono::Utc::now(),
            notes: None,
            client_id: client_id.map(String::from),
            save_id: None,
            duration_sec: Some(3600),
            exercises: vec![NewWorkoutExercise {
                exercise_id: 1,
                sets: vec![NewSet {
                    weight_kg,
                    reps,
                    rir: Some(2),
                    side: None,
                    set_type: None,
                    body_weight_kg: None,
                }],
                superset_with_next: false,
                notes: None,
            }],
        }
    }

    #[test]
    fn workouts_are_checked() {
        let id = "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90";
        assert_eq!(check_workout(&workout(62.5, 8, Some(id))), Ok("Push day"));
        assert!(
            check_workout(&workout(62.5, 8, None)).is_ok(),
            "no client id"
        );
        assert!(check_workout(&workout(62.5, 0, None)).is_err(), "zero reps");
        let mut no_sets = workout(62.5, 8, None);
        no_sets.exercises[0].sets.clear();
        assert!(check_workout(&no_sets).is_err(), "an exercise with no sets");
        no_sets.exercises.clear();
        assert!(check_workout(&no_sets).is_err(), "no exercises");
        let sized = |exercises: usize, sets: usize| {
            let mut w = workout(40.0, 10, None);
            w.exercises = (0..exercises)
                .map(|_| NewWorkoutExercise {
                    exercise_id: 1,
                    sets: (0..sets)
                        .map(|_| NewSet {
                            weight_kg: 40.0,
                            reps: 10,
                            rir: None,
                            side: None,
                            set_type: None,
                            body_weight_kg: None,
                        })
                        .collect(),
                    superset_with_next: false,
                    notes: None,
                })
                .collect();
            w
        };
        assert!(check_workout(&sized(6, 50)).is_ok(), "300 sets in all");
        let mut one_over = sized(6, 50);
        one_over.exercises.append(&mut sized(1, 1).exercises);
        assert!(check_workout(&one_over).is_err(), "301 sets in all");
        assert!(check_workout(&sized(1, 51)).is_err(), "51 sets of one");
        assert!(check_workout(&sized(51, 1)).is_err(), "51 exercises");
        let mut with_notes = workout(62.5, 8, None);
        with_notes.notes = Some("felt strong\nup 2.5 kg next time".into());
        assert!(
            check_workout(&with_notes).is_ok(),
            "notes may have newlines"
        );
        with_notes.name = "Push\u{202E}day".into();
        assert!(check_workout(&with_notes).is_err(), "bidi override in name");
        let mut noted = workout(62.5, 8, None);
        noted.exercises[0].notes = Some("seat on 4\nleft knee sore".into());
        assert!(
            check_workout(&noted).is_ok(),
            "an exercise note with a newline"
        );
        noted.exercises[0].notes = Some("x".repeat(501));
        assert!(check_workout(&noted).is_err(), "an exercise note over 500");
        noted.exercises[0].notes = Some("seat\u{0}4".into());
        assert!(
            check_workout(&noted).is_err(),
            "a null byte in an exercise note"
        );
        assert!(
            check_workout(&workout(-1.0, 8, None)).is_err(),
            "negative weight"
        );
        assert!(
            check_workout(&workout(f64::NAN, 8, None)).is_err(),
            "NaN weight"
        );
        assert!(
            check_workout(&workout(62.5, 8, Some("abc"))).is_err(),
            "bad client id"
        );
        let mut one_side = workout(20.0, 10, None);
        one_side.exercises[0].sets[0].side = Some("L".into());
        assert!(check_workout(&one_side).is_ok(), "left side");
        one_side.exercises[0].sets[0].side = Some("X".into());
        assert!(check_workout(&one_side).is_err(), "unknown side");
        let mut typed = workout(40.0, 10, None);
        typed.exercises[0].sets[0].set_type = Some("warmup".into());
        assert!(check_workout(&typed).is_ok(), "a warm-up set");
        typed.exercises[0].sets[0].set_type = Some("cooldown".into());
        assert!(check_workout(&typed).is_err(), "unknown set type");
        let mut pull_up = workout(20.0, 8, None);
        pull_up.exercises[0].sets[0].body_weight_kg = Some(80.0);
        assert!(check_workout(&pull_up).is_ok(), "a weighted pull-up");
        pull_up.exercises[0].sets[0].body_weight_kg = Some(10.0);
        assert!(check_workout(&pull_up).is_err(), "body weight under 20 kg");
        pull_up.exercises[0].sets[0].body_weight_kg = Some(f64::NAN);
        assert!(check_workout(&pull_up).is_err(), "NaN body weight");
        let mut later = workout(40.0, 10, None);
        later.date = chrono::Utc::now() + chrono::Duration::minutes(30);
        assert!(check_workout(&later).is_ok(), "a phone clock a little fast");
        later.date = chrono::Utc::now() + chrono::Duration::days(2);
        assert!(check_workout(&later).is_err(), "in the future");
        let mut old = workout(40.0, 10, None);
        old.date = "1970-01-01T00:00:00Z".parse().unwrap();
        assert!(check_workout(&old).is_ok(), "the first day of 1970");
        old.date = "1969-12-31T23:59:59Z".parse().unwrap();
        assert_eq!(
            check_workout(&old),
            Err("a workout can't be before 1970".into()),
            "a typo'd year"
        );
    }

    fn logged(weight_kg: f64, reps: i32, rir: Option<i32>, set_type: Option<&str>) -> LoggedSet {
        LoggedSet {
            weight_kg,
            reps,
            rir,
            side: None,
            set_type: set_type.map(String::from),
            body_weight_kg: None,
        }
    }

    #[test]
    fn plus_goes_up_only_when_every_working_set_hit_its_reps() {
        let set = |kg, reps| logged(kg, reps, None, None);
        let next = |top_kg, up| Some(NextLift { top_kg, up });
        assert_eq!(
            next_lift(&[set(77.5, 8), set(80.0, 8)], None),
            next(80.0, true),
            "from the heaviest"
        );
        assert_eq!(
            next_lift(&[set(80.0, 8), set(80.0, 6)], None),
            next(80.0, false),
            "a set short of the first set's reps"
        );
        for all_out in [
            logged(80.0, 8, Some(0), None),
            logged(80.0, 8, None, Some("failure")),
        ] {
            assert_eq!(next_lift(&[all_out], None), next(80.0, false), "all-out");
        }
        let with_warmup = [
            logged(40.0, 5, None, Some("warmup")),
            set(80.0, 8),
            set(80.0, 8),
        ];
        assert_eq!(
            next_lift(&with_warmup, Some(10)),
            next(80.0, false),
            "short of the routine's 10; the warm-up's 5 reps and 40 kg don't count"
        );
        assert_eq!(next_lift(&with_warmup, Some(8)), next(80.0, true));
        assert_eq!(next_lift(&[], None), None, "never done");
        assert_eq!(
            next_lift(&[logged(40.0, 10, None, Some("warmup"))], None),
            None,
            "only warm-ups"
        );
    }

    // What the saved copy of a workout lacks, for one finished on two devices
    #[test]
    fn only_sets_the_saved_workout_lacks_are_added() {
        let set = |weight_kg: f64, reps: i32| NewSet {
            weight_kg,
            reps,
            rir: None,
            side: None,
            set_type: None,
            body_weight_kg: None,
        };
        let sent = |exercise_id: i32, sets: &[(f64, i32)]| NewWorkoutExercise {
            exercise_id,
            sets: sets.iter().map(|(kg, reps)| set(*kg, *reps)).collect(),
            superset_with_next: false,
            notes: None,
        };
        let saved = |exercise_id: i32, sets: &[(f64, i32)]| LoggedExercise {
            exercise_id,
            name: "Press".into(),
            equipment: None,
            superset_with_next: false,
            sets: sets
                .iter()
                .map(|(weight_kg, reps)| LoggedSet {
                    weight_kg: *weight_kg,
                    reps: *reps,
                    rir: None,
                    side: None,
                    set_type: None,
                    body_weight_kg: None,
                })
                .collect(),
            notes: None,
        };
        let merged = |a: Vec<LoggedExercise>, b: &[NewWorkoutExercise]| {
            with_missing_sets(a, b).map(|out| {
                out.iter()
                    .map(|e| {
                        let sets = e.sets.iter().map(|s| (s.weight_kg, s.reps)).collect();
                        (e.exercise_id, sets)
                    })
                    .collect::<Vec<(i32, Vec<(f64, i32)>)>>()
            })
        };
        let twice = [(60.0, 8), (60.0, 8)];
        assert_eq!(
            merged(vec![saved(1, &twice)], &[sent(1, &twice[..1])]),
            None
        );
        assert_eq!(
            merged(vec![saved(1, &twice[..1])], &[sent(1, &twice)]),
            Some(vec![(1, twice.to_vec())]),
            "two alike and one saved: one is missing"
        );
        assert_eq!(
            merged(
                vec![saved(1, &[(60.0, 8)]), saved(1, &[(40.0, 12)])],
                &[
                    sent(1, &[(60.0, 8)]),
                    sent(1, &[(40.0, 12)]),
                    sent(2, &[(20.0, 5)])
                ],
            ),
            Some(vec![
                (1, vec![(60.0, 8)]),
                (1, vec![(40.0, 12)]),
                (2, vec![(20.0, 5)])
            ]),
            "the same exercise twice stays two, and a new one goes last"
        );
    }
}
