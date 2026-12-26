// Routines: a member's own workout plans. Each lists exercises in order, with how many sets of
// each and the reps, weight and RIR to aim for; the Workout tab starts a workout from one in a tap
use axum::{Json, extract::Path, http::StatusCode};
use serde_json::{Value, json};

use crate::extractors::{AuthUser, Member};
use crate::models::{NewRoutine, Routine, RoutineExercise};
use crate::passwords::{fits, plain};
use crate::state::{
    ApiResult, Db, all_rows, bad_request, batch, change_own, col, insert_id, internal, one_row,
};
use crate::text::t;
use crate::workouts::{REPS, RIR, SET_KG, check_client_id, check_exercises};

// Free members keep this many; Plus members up to MAX_ROUTINES, a cap so one account can't fill the disk
const FREE_ROUTINES: i32 = 3;
const MAX_ROUTINES: i32 = 100;

// Checks a routine before it is saved; returns the trimmed name
pub fn check_routine(r: &NewRoutine) -> Result<&str, String> {
    let name = r.name.trim();
    if name.is_empty() || !fits(name, 200) {
        return Err(t("routines.nameLength").into());
    }
    if !plain(name, false) {
        return Err(t("routines.nameHidden").into());
    }
    if r.exercises.is_empty() || r.exercises.len() > 50 {
        return Err(t("routines.size").into());
    }
    for e in &r.exercises {
        if !(1..=20).contains(&e.sets) {
            return Err(t("routines.sets").into());
        }
        if e.reps.is_some_and(|n| !REPS.contains(&n)) {
            return Err(t("routines.reps").into());
        }
        // NaN fails every comparison, so this rejects it too
        if e.weight_kg.is_some_and(|w| !SET_KG.contains(&w)) {
            return Err(t("routines.weight").into());
        }
        if e.rir.is_some_and(|n| !RIR.contains(&n)) {
            return Err(t("routines.rir").into());
        }
    }
    Ok(name)
}

pub async fn list_routines(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Vec<Routine>>> {
    routines_of(&mut db, user_id).await.map(Json)
}

// This and the three below do the work for the member's own route and for their PT's (coaching.rs).
// The caller has tagged the connection with the member
pub async fn routines_of(db: &mut Db, user_id: i32) -> ApiResult<Vec<Routine>> {
    let rows = all_rows(
        db,
        "SELECT r.Id, r.Name, r.SetByCoach, re.ExerciseId, e.Name AS ExerciseName, e.Equipment, re.Sets, re.Reps,
                re.WeightKg, re.Rir, re.SupersetWithNext
         FROM dbo.Routines r
         LEFT JOIN dbo.RoutineExercises re ON re.RoutineId = r.Id
         LEFT JOIN dbo.Exercises e ON e.Id = re.ExerciseId
         WHERE r.UserId = @P1
         ORDER BY r.Name, r.Id, re.Position",
        &[&user_id],
    )
    .await?;
    // One row per exercise; rows for the same routine arrive together
    let mut out: Vec<Routine> = Vec::new();
    for r in &rows {
        let id: i32 = col(r, "Id")?;
        if out.last().map(|x| x.id) != Some(id) {
            out.push(Routine {
                id,
                name: col::<&str>(r, "Name")?.to_string(),
                exercises: vec![],
                from_pt: col(r, "SetByCoach")?,
            });
        }
        // A routine whose exercises were all deleted from the library comes back as one empty row
        if let (Some(routine), Some(exercise_id)) = (out.last_mut(), r.get::<i32, _>("ExerciseId"))
        {
            routine.exercises.push(RoutineExercise {
                exercise_id,
                name: col::<&str>(r, "ExerciseName")?.to_string(),
                equipment: r.get::<&str, _>("Equipment").map(String::from),
                sets: col(r, "Sets")?,
                reps: r.get("Reps"),
                weight_kg: r.get("WeightKg"),
                rir: r.get("Rir"),
                superset_with_next: col(r, "SupersetWithNext")?,
            });
        }
    }
    Ok(out)
}

// Writes a routine's exercises, in order, in one statement. The caller has the transaction open.
// LOOP JOIN as in workouts::insert_exercises: a scan for the foreign keys would deadlock two saves
async fn insert_items(db: &mut Db, routine_id: i32, r: &NewRoutine) -> ApiResult<()> {
    let items: Vec<Value> = r
        .exercises
        .iter()
        .enumerate()
        .map(|(i, e)| {
            json!({ "position": i, "exerciseId": e.exercise_id, "sets": e.sets, "reps": e.reps,
                    "weightKg": e.weight_kg, "rir": e.rir, "withNext": e.superset_with_next })
        })
        .collect();
    db.execute(
        "INSERT INTO dbo.RoutineExercises
            (RoutineId, ExerciseId, Position, Sets, Reps, WeightKg, Rir, SupersetWithNext)
         SELECT @P1, ExerciseId, Position, Sets, Reps, WeightKg, Rir, WithNext
         FROM OPENJSON(@P2) WITH (Position INT '$.position', ExerciseId INT '$.exerciseId',
                                  Sets INT '$.sets', Reps INT '$.reps', WeightKg FLOAT '$.weightKg',
                                  Rir INT '$.rir', WithNext BIT '$.withNext')
         ORDER BY Position
         OPTION (LOOP JOIN)",
        &[&routine_id, &Value::Array(items).to_string()],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

pub async fn create_routine(
    Member(user_id, plus, mut db): Member,
    Json(r): Json<NewRoutine>,
) -> ApiResult<StatusCode> {
    let own_limit = if plus { MAX_ROUTINES } else { FREE_ROUTINES };
    add_routine(&mut db, user_id, &r, Some(own_limit)).await?;
    Ok(StatusCode::CREATED)
}

// own_limit: how many of their own the member may keep. None when their PT is adding it: those
// don't count toward it, only toward MAX_ROUTINES
pub async fn add_routine(
    db: &mut Db,
    user_id: i32,
    r: &NewRoutine,
    own_limit: Option<i32>,
) -> ApiResult<()> {
    let name = check_routine(r).map_err(bad_request)?;
    check_client_id(r.client_id.as_deref())?;
    check_exercises(db, user_id, r.exercises.iter().map(|e| e.exercise_id)).await?;
    // If anything fails before COMMIT, the connection closes and SQL Server undoes it all
    batch(db, "BEGIN TRANSACTION").await?;
    // Counted inside it and locked, like create_recipe, so two at once can't both take the last place
    let counts = one_row(
        db,
        "SELECT COUNT(*) AS Total, COUNT(CASE WHEN SetByCoach = 0 THEN 1 END) AS Own,
                COUNT(CASE WHEN ClientId = @P2 THEN 1 END) AS Same
         FROM dbo.Routines WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @P1",
        &[&user_id, &r.client_id],
    )
    .await?
    .ok_or_else(|| internal("no routine count"))?;
    // A phone that never heard our answer sends the routine again: it's stored already. Before the
    // limits, as that one may have taken the last place
    if col::<i32>(&counts, "Same")? > 0 {
        return batch(db, "COMMIT").await;
    }
    let (total, own): (i32, i32) = (col(&counts, "Total")?, col(&counts, "Own")?);
    if total >= MAX_ROUTINES {
        return Err(bad_request(t("routines.limit")));
    }
    if own_limit.is_some_and(|limit| own >= limit) {
        return Err((StatusCode::FORBIDDEN, t("routines.freeLimit").into()));
    }
    let id = insert_id(
        db,
        "INSERT INTO dbo.Routines (UserId, Name, SetByCoach, ClientId) OUTPUT INSERTED.Id
         VALUES (@P1, @P2, @P3, @P4)",
        &[&user_id, &name, &own_limit.is_none(), &r.client_id],
    )
    .await?;
    insert_items(db, id, r).await?;
    batch(db, "COMMIT").await
}

// Renames a routine and replaces what's in it. Editing one is allowed past the free cap
pub async fn update_routine(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
    Json(r): Json<NewRoutine>, // Json must be the last argument
) -> ApiResult<StatusCode> {
    edit_routine(&mut db, user_id, id, &r).await?;
    Ok(StatusCode::OK)
}

pub async fn edit_routine(db: &mut Db, user_id: i32, id: i32, r: &NewRoutine) -> ApiResult<()> {
    let name = check_routine(r).map_err(bad_request)?;
    check_exercises(db, user_id, r.exercises.iter().map(|e| e.exercise_id)).await?;
    // Same as add_routine: an early return closes the connection, which undoes the transaction
    batch(db, "BEGIN TRANSACTION").await?;
    change_own(
        db,
        "UPDATE dbo.Routines SET Name = @P3 WHERE Id = @P1 AND UserId = @P2",
        &[&id, &user_id, &name],
        t("routines.notFound"),
    )
    .await?;
    db.execute(
        "DELETE FROM dbo.RoutineExercises WHERE RoutineId = @P1",
        &[&id],
    )
    .await
    .map_err(internal)?;
    insert_items(db, id, r).await?;
    batch(db, "COMMIT").await
}

pub async fn delete_routine(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    remove_routine(&mut db, user_id, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove_routine(db: &mut Db, user_id: i32, id: i32) -> ApiResult<()> {
    // Its exercises cascade
    change_own(
        db,
        "DELETE FROM dbo.Routines WHERE Id = @P1 AND UserId = @P2",
        &[&id, &user_id],
        t("routines.notFound"),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::RoutineItem;

    fn routine(name: &str, sets: i32, reps: Option<i32>) -> NewRoutine {
        NewRoutine {
            name: name.into(),
            exercises: vec![RoutineItem {
                exercise_id: 1,
                sets,
                reps,
                weight_kg: Some(80.0),
                rir: Some(2),
                superset_with_next: false,
            }],
            client_id: None,
        }
    }

    #[test]
    fn routines_are_checked() {
        assert_eq!(
            check_routine(&routine(" Push A ", 3, Some(8))),
            Ok("Push A")
        );
        assert!(
            check_routine(&routine("Pull", 4, None)).is_ok(),
            "no rep target"
        );
        assert!(check_routine(&routine("  ", 3, None)).is_err(), "no name");
        assert!(check_routine(&routine("Legs", 0, None)).is_err(), "no sets");
        assert!(
            check_routine(&routine("Legs", 21, None)).is_err(),
            "too many sets"
        );
        assert!(
            check_routine(&routine("Legs", 3, Some(0))).is_err(),
            "zero reps"
        );
        assert!(
            check_routine(&routine("Legs\u{202E}", 3, None)).is_err(),
            "bidi override in name"
        );
        let mut heavy = routine("Legs", 3, None);
        heavy.exercises[0].weight_kg = Some(1000.5);
        assert!(check_routine(&heavy).is_err(), "too heavy");
        heavy.exercises[0].weight_kg = Some(f64::NAN);
        assert!(check_routine(&heavy).is_err(), "NaN weight");
        heavy.exercises[0].weight_kg = None;
        heavy.exercises[0].rir = Some(11);
        assert!(check_routine(&heavy).is_err(), "RIR past 10");
        heavy.exercises[0].rir = None;
        assert!(check_routine(&heavy).is_ok(), "no weight or RIR target");
        let mut empty = routine("Legs", 3, None);
        empty.exercises.clear();
        assert!(check_routine(&empty).is_err(), "no exercises");
    }
}
