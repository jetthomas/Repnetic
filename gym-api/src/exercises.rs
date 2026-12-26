use axum::{
    Json,
    extract::{Path, Query},
    http::StatusCode,
};
use serde_json::{Value, json};

use crate::extractors::{AdminUser, AuthUser, Member, PlusUser};
use crate::models::{Exercise, ExerciseQuery, NewExercise};
use crate::passwords::{fits, plain};
use crate::state::{
    ApiResult, Db, all_rows, bad_request, batch, change_own, col, count_rows, insert_id, internal,
    one_row,
};
use crate::text::t;

// The 17 muscle names free-exercise-db uses; admin-added exercises pick from the same list
pub const MUSCLES: [&str; 17] = [
    "abdominals",
    "abductors",
    "adductors",
    "biceps",
    "calves",
    "chest",
    "forearms",
    "glutes",
    "hamstrings",
    "lats",
    "lower back",
    "middle back",
    "neck",
    "quadriceps",
    "shoulders",
    "traps",
    "triceps",
];

// Checks an exercise before it is saved; returns the trimmed name
pub fn check_exercise(e: &NewExercise) -> Result<&str, String> {
    let name = e.name.trim();
    if name.is_empty() || !fits(name, 100) {
        return Err(t("exercises.nameLength").into());
    }
    if !plain(name, false) || e.equipment.as_deref().is_some_and(|q| !plain(q, false)) {
        return Err(t("shared.hiddenInNames").into());
    }
    if e.primary_muscles.is_empty() {
        return Err(t("exercises.needMuscle").into());
    }
    let all: Vec<&String> = e
        .primary_muscles
        .iter()
        .chain(&e.secondary_muscles)
        .collect();
    if all.iter().any(|m| !MUSCLES.contains(&m.as_str())) {
        return Err(t("exercises.badMuscle").into());
    }
    // The table's key is (exercise, muscle), so each muscle may appear once in total
    let unique: std::collections::HashSet<&String> = all.iter().copied().collect();
    if unique.len() != all.len() {
        return Err(t("exercises.muscleTwice").into());
    }
    if e.equipment.as_deref().is_some_and(|q| !fits(q, 30)) {
        return Err(t("exercises.equipmentLength").into());
    }
    Ok(name)
}

// Every member reads the shared list plus their own exercises; admins change the shared list,
// and each member changes only their own (the routes below)
pub async fn list_exercises(
    AuthUser(user_id, mut db): AuthUser,
    Query(f): Query<ExerciseQuery>,
) -> ApiResult<Json<Vec<Exercise>>> {
    let q = f.q.unwrap_or_default();
    let muscle = f.muscle.unwrap_or_default();
    // No name is over 100 characters, so a longer search can't match anything
    if !fits(&q, 100) || (!muscle.is_empty() && !MUSCLES.contains(&muscle.as_str())) {
        return Err(bad_request(t("exercises.badSearch")));
    }
    let rows = all_rows(
        &mut db,
        "SELECT e.Id, e.Name, e.Equipment, e.OwnerUserId, m.Muscle, m.Role,
                CAST(IIF(e.Instructions IS NULL, 0, 1) AS BIT) AS HowTo
         FROM dbo.Exercises e
         LEFT JOIN dbo.ExerciseMuscles m ON m.ExerciseId = e.Id
         WHERE (e.OwnerUserId IS NULL OR e.OwnerUserId = @P3)
           AND (@P1 = N'' OR e.Name LIKE N'%' + @P1 + N'%')
           AND (@P2 = N'' OR EXISTS (SELECT 1 FROM dbo.ExerciseMuscles x
                                     WHERE x.ExerciseId = e.Id AND x.Muscle = @P2))
         ORDER BY e.Name, e.Id",
        &[&q.as_str(), &muscle.as_str(), &user_id],
    )
    .await?;
    // One row per muscle; rows for the same exercise arrive together
    let mut out: Vec<Exercise> = Vec::new();
    for r in &rows {
        let id: i32 = col(r, "Id")?;
        if out.last().map(|e| e.id) != Some(id) {
            out.push(Exercise {
                id,
                name: col::<&str>(r, "Name")?.to_string(),
                equipment: r.get::<&str, _>("Equipment").map(str::to_string),
                primary_muscles: vec![],
                secondary_muscles: vec![],
                mine: r.get::<i32, _>("OwnerUserId") == Some(user_id),
                how_to: col(r, "HowTo")?,
            });
        }
        if let (Some(e), Some(m), Some(role)) = (
            out.last_mut(),
            r.get::<&str, _>("Muscle"),
            r.get::<&str, _>("Role"),
        ) {
            if role == "primary" {
                e.primary_muscles.push(m.to_string());
            } else {
                e.secondary_muscles.push(m.to_string());
            }
        }
    }
    Ok(Json(out))
}

// How to do a shared exercise, step by step (Plus). A route of its own, as the steps come to over half
// a megabyte and the list is downloaded with each workout
pub async fn how_to(PlusUser(_, mut db): PlusUser, Path(id): Path<i32>) -> ApiResult<Json<Value>> {
    let row = one_row(
        &mut db,
        "SELECT Instructions FROM dbo.Exercises
         WHERE Id = @P1 AND OwnerUserId IS NULL AND Instructions IS NOT NULL",
        &[&id],
    )
    .await?
    .ok_or((StatusCode::NOT_FOUND, t("exercises.noSteps").to_string()))?;
    let steps: Vec<&str> = col::<&str>(&row, "Instructions")?.lines().collect();
    Ok(Json(json!({ "steps": steps })))
}

// Writes an exercise's muscle rows in one statement; the caller has already cleared any old ones.
// LOOP JOIN as in workouts::insert_exercises: a scan for the foreign key would deadlock two saves
async fn save_muscles(db: &mut Db, id: i32, e: &NewExercise) -> ApiResult<()> {
    let rows: Vec<Value> = [
        (&e.primary_muscles, "primary"),
        (&e.secondary_muscles, "secondary"),
    ]
    .into_iter()
    .flat_map(|(muscles, role)| {
        muscles
            .iter()
            .map(move |m| json!({ "muscle": m, "role": role }))
    })
    .collect();
    db.execute(
        "INSERT INTO dbo.ExerciseMuscles (ExerciseId, Muscle, Role)
         SELECT @P1, Muscle, Role
         FROM OPENJSON(@P2) WITH (Muscle NVARCHAR(MAX) '$.muscle', Role NVARCHAR(MAX) '$.role')
         OPTION (LOOP JOIN)",
        &[&id, &Value::Array(rows).to_string()],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

// Whose exercise the queries below may touch: SHARED = the shared library (no member has Id 0),
// otherwise a member's id. Admins pass SHARED and members their own id, so neither reaches the other's
const SHARED: i32 = 0;

// No two exercises one person sees may share a name, or the picker shows two identical rows:
// the shared library for admins, the shared library plus their own for a member.
// `id` is the exercise being renamed (0 for a new one), which may keep its own name
async fn check_name_free(db: &mut Db, owner: i32, id: i32, name: &str) -> ApiResult<()> {
    let taken = count_rows(
        db,
        "SELECT COUNT(*) FROM dbo.Exercises
         WHERE Name = @P1 AND Id <> @P2 AND (OwnerUserId IS NULL OR OwnerUserId = NULLIF(@P3, 0))",
        &[&name, &id, &owner],
    )
    .await?;
    if taken > 0 {
        return Err(bad_request(t("exercises.nameTaken")));
    }
    Ok(())
}

async fn save_exercise(db: &mut Db, owner: i32, e: &NewExercise) -> ApiResult<StatusCode> {
    let name = check_exercise(e).map_err(bad_request)?;
    check_name_free(db, owner, 0, name).await?;
    // If anything fails before COMMIT, the connection closes and SQL Server undoes it all
    batch(db, "BEGIN TRANSACTION").await?;
    let id = insert_id(
        db,
        "INSERT INTO dbo.Exercises (Name, Equipment, OwnerUserId) OUTPUT INSERTED.Id
         VALUES (@P1, @P2, NULLIF(@P3, 0))",
        &[&name, &e.equipment, &owner],
    )
    .await?;
    save_muscles(db, id, e).await?;
    batch(db, "COMMIT").await?;
    Ok(StatusCode::CREATED)
}

async fn replace_exercise(
    db: &mut Db,
    owner: i32,
    id: i32,
    e: &NewExercise,
) -> ApiResult<StatusCode> {
    let name = check_exercise(e).map_err(bad_request)?;
    check_name_free(db, owner, id, name).await?;
    // Same as save: an early return closes the connection, which undoes the transaction
    batch(db, "BEGIN TRANSACTION").await?;
    change_own(
        db,
        "UPDATE dbo.Exercises SET Name = @P2, Equipment = @P3
         WHERE Id = @P1 AND ISNULL(OwnerUserId, 0) = @P4",
        &[&id, &name, &e.equipment, &owner],
        t("exercises.notFound"),
    )
    .await?;
    db.execute(
        "DELETE FROM dbo.ExerciseMuscles WHERE ExerciseId = @P1",
        &[&id],
    )
    .await
    .map_err(internal)?;
    save_muscles(db, id, e).await?;
    batch(db, "COMMIT").await?;
    Ok(StatusCode::OK)
}

async fn remove_exercise(db: &mut Db, owner: i32, id: i32) -> ApiResult<StatusCode> {
    let done = db
        .execute(
            "DELETE FROM dbo.Exercises WHERE Id = @P1 AND ISNULL(OwnerUserId, 0) = @P2",
            &[&id, &owner],
        )
        .await
        .map(|r| r.total());
    match done {
        Ok(0) => Err((StatusCode::NOT_FOUND, t("exercises.notFound").into())),
        Ok(_) => Ok(StatusCode::NO_CONTENT),
        // 547 = a foreign key stopped it: the exercise is in a logged workout
        Err(tiberius::error::Error::Server(e)) if e.code() == 547 => {
            Err((StatusCode::CONFLICT, t("exercises.logged").into()))
        }
        Err(e) => Err(internal(e)),
    }
}

pub async fn create_exercise(
    AdminUser(_, mut db): AdminUser,
    Json(e): Json<NewExercise>,
) -> ApiResult<StatusCode> {
    save_exercise(&mut db, SHARED, &e).await
}

pub async fn update_exercise(
    AdminUser(_, mut db): AdminUser,
    Path(id): Path<i32>,
    Json(e): Json<NewExercise>, // Json must be the last argument
) -> ApiResult<StatusCode> {
    replace_exercise(&mut db, SHARED, id, &e).await
}

// How many members' routines hold it, shown before an admin deletes it: it goes from them all.
// RoutineExercises has no row-level security, so the count takes in every member's
pub async fn exercise_routines(
    AdminUser(_, mut db): AdminUser,
    Path(id): Path<i32>,
) -> ApiResult<Json<Value>> {
    let routines = count_rows(
        &mut db,
        "SELECT COUNT(DISTINCT RoutineId) FROM dbo.RoutineExercises WHERE ExerciseId = @P1",
        &[&id],
    )
    .await?;
    Ok(Json(json!({ "routines": routines })))
}

pub async fn delete_exercise(
    AdminUser(_, mut db): AdminUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    remove_exercise(&mut db, SHARED, id).await
}

// Free members add this many of their own (the shared library has over 1,000); Plus members up to
// MAX_OWN_EXERCISES, a cap so one account can't fill the database's disk. Like routines, ones made
// past the free cap stay usable and editable after Plus ends
const FREE_OWN_EXERCISES: i32 = 5;
const MAX_OWN_EXERCISES: i32 = 200;

// Settings → My exercises: a member's own, which only they see and use
pub async fn create_my_exercise(
    Member(user_id, plus, mut db): Member,
    Json(e): Json<NewExercise>,
) -> ApiResult<StatusCode> {
    // An early return closes the connection, which undoes the transaction. save_exercise's own
    // BEGIN/COMMIT nest inside this one; the COMMIT below is the real one
    batch(&mut db, "BEGIN TRANSACTION").await?;
    // Counted inside it and locked, like create_recipe, so two at once can't both take the last place
    let count = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Exercises WITH (UPDLOCK, HOLDLOCK) WHERE OwnerUserId = @P1",
        &[&user_id],
    )
    .await?;
    if !plus && count >= FREE_OWN_EXERCISES {
        return Err((StatusCode::FORBIDDEN, t("exercises.freeLimit").into()));
    }
    if count >= MAX_OWN_EXERCISES {
        return Err(bad_request(t("exercises.limit")));
    }
    let status = save_exercise(&mut db, user_id, &e).await?;
    batch(&mut db, "COMMIT").await?;
    Ok(status)
}

pub async fn update_my_exercise(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
    Json(e): Json<NewExercise>, // Json must be the last argument
) -> ApiResult<StatusCode> {
    replace_exercise(&mut db, user_id, id, &e).await
}

pub async fn delete_my_exercise(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    remove_exercise(&mut db, user_id, id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ex(name: &str, primary: &[&str], secondary: &[&str]) -> NewExercise {
        NewExercise {
            name: name.into(),
            equipment: None,
            primary_muscles: primary.iter().map(|s| s.to_string()).collect(),
            secondary_muscles: secondary.iter().map(|s| s.to_string()).collect(),
        }
    }

    #[test]
    fn exercises_are_checked() {
        assert_eq!(
            check_exercise(&ex(" Cable fly ", &["chest"], &["shoulders"])),
            Ok("Cable fly")
        );
        assert!(
            check_exercise(&ex("", &["chest"], &[])).is_err(),
            "empty name"
        );
        assert!(
            check_exercise(&ex("Fly", &[], &["chest"])).is_err(),
            "no main muscle"
        );
        assert!(
            check_exercise(&ex("Fly", &["pecs"], &[])).is_err(),
            "unknown muscle"
        );
        assert!(
            check_exercise(&ex("Fly", &["chest"], &["chest"])).is_err(),
            "both lists"
        );
        assert!(
            check_exercise(&ex("Fly\u{0}", &["chest"], &[])).is_err(),
            "control character"
        );
    }
}
