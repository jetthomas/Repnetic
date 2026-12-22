// The workout in progress, shared between a member's devices (KAN-17): start it on a phone, carry on
// on an iPad. One per member. The apps keep their own copy and work without this one, offline too.
// Each save says which one it was made from (`version`), so a device that has missed something is told
// (409) rather than undoing it; it then fetches this copy, and puts the two together (draftSync.js)
use axum::{
    Json,
    extract::{Path, Query},
    http::StatusCode,
};

use crate::coaching::duplicate;
use crate::extractors::AuthUser;
use crate::models::{Draft, DraftQuery, DraftSaved, DraftState};
use crate::state::{ApiResult, bad_request, col, internal, one_row, set_user};
use crate::workouts::is_client_id;

// A long workout is about 30 KB; the row is replaced, never added to, so this is a member's lot
const MAX_BODY: usize = 100_000;

// One that was finished is in Workouts under the same ClientId. Here, not where a workout is saved: a
// slow save of the draft could land just after that
const CLEAR_FINISHED: &str = "DELETE d FROM dbo.WorkoutDrafts d WHERE d.UserId = @P1
     AND EXISTS (SELECT 1 FROM dbo.Workouts w WHERE w.UserId = @P1 AND w.ClientId = d.ClientId);";

// `have`: the one the device holds. It's told whether that one was finished or discarded elsewhere;
// one that is neither, and isn't here, the server never had (or lost), so the device keeps it
pub async fn get_draft(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<DraftQuery>,
) -> ApiResult<Json<DraftState>> {
    let have = q.have.unwrap_or_default();
    set_user(&mut db, user_id).await.map_err(internal)?;
    let row = one_row(
        &mut db,
        &format!(
            "SET NOCOUNT ON;
             {CLEAR_FINISHED}
             SELECT d.ClientId, d.Version, d.Body,
               CAST(CASE WHEN EXISTS (SELECT 1 FROM dbo.Workouts w
                 WHERE w.UserId = @P1 AND w.ClientId = @P2) THEN 1 ELSE 0 END AS BIT) AS Finished
             FROM (VALUES (1)) AS one(n) LEFT JOIN dbo.WorkoutDrafts d ON d.UserId = @P1"
        ),
        &[&user_id, &have],
    )
    .await?
    .ok_or_else(|| internal("no draft row"))?;
    let client_id: Option<&str> = row.get("ClientId");
    let body: Option<&str> = row.get("Body");
    Ok(Json(DraftState {
        finished: col(&row, "Finished")?,
        discarded: body.is_none() && client_id == Some(have.as_str()),
        draft: match (client_id, body) {
            (Some(id), Some(body)) => Some(Draft {
                client_id: id.into(),
                version: col(&row, "Version")?,
                body: body.into(),
            }),
            _ => None,
        },
    }))
}

// `version` is the one this was made from; 0 for a workout the server hasn't had yet. A new one only
// goes in when no other is in progress
pub async fn put_draft(
    AuthUser(user_id, mut db): AuthUser,
    Json(d): Json<Draft>,
) -> ApiResult<Json<DraftSaved>> {
    if !is_client_id(&d.client_id) {
        return Err(bad_request("clientId must be a UUID"));
    }
    if d.body.len() > MAX_BODY {
        return Err((
            StatusCode::PAYLOAD_TOO_LARGE,
            "This workout is too long to share between devices.".into(),
        ));
    }
    set_user(&mut db, user_id).await.map_err(internal)?;
    let saved = db
        .execute(
            format!(
                "SET NOCOUNT ON;
                 {CLEAR_FINISHED}
                 DELETE FROM dbo.WorkoutDrafts
                 WHERE @P3 = 0 AND UserId = @P1 AND Body IS NULL AND ClientId <> @P2;
                 SET NOCOUNT OFF;
                 IF @P3 = 0
                   INSERT INTO dbo.WorkoutDrafts (UserId, ClientId, Version, Body)
                   SELECT @P1, @P2, 1, @P4
                   WHERE NOT EXISTS (SELECT 1 FROM dbo.WorkoutDrafts WHERE UserId = @P1)
                     AND NOT EXISTS (SELECT 1 FROM dbo.Workouts WHERE UserId = @P1 AND ClientId = @P2);
                 ELSE
                   UPDATE dbo.WorkoutDrafts
                   SET Body = @P4, Version = Version + 1, UpdatedAt = SYSUTCDATETIME()
                   WHERE UserId = @P1 AND ClientId = @P2 AND Version = @P3 AND Body IS NOT NULL;"
            ),
            &[&user_id, &d.client_id, &d.version, &d.body],
        )
        .await
        .map(|rows| rows.total());
    match saved {
        Ok(1..) => Ok(Json(DraftSaved {
            version: d.version + 1,
        })),
        // Two devices at once, and the other one's went in
        Err(e) if !duplicate(&e) => Err(internal(e)),
        _ => Err((
            StatusCode::CONFLICT,
            "This workout has changed on another device.".into(),
        )),
    }
}

// Discarded. The row stays without its sets, so the other devices know it was thrown away; the next
// workout takes its place. Already gone is fine too
pub async fn delete_draft(
    AuthUser(user_id, mut db): AuthUser,
    Path(client_id): Path<String>,
) -> ApiResult<StatusCode> {
    set_user(&mut db, user_id).await.map_err(internal)?;
    db.execute(
        "UPDATE dbo.WorkoutDrafts SET Body = NULL, UpdatedAt = SYSUTCDATETIME()
         WHERE UserId = @P1 AND ClientId = @P2",
        &[&user_id, &client_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}
