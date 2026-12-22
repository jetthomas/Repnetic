// PT coaching (KAN-28): the link between a PT and a client, from the first invite to its end.
// {id} in every path is the link (dbo.Coaching.Id), never a member's id
use axum::{
    Json,
    extract::{Path, Query},
    http::StatusCode,
};
use chrono::NaiveDateTime;

use crate::auth::member_row;
use crate::extractors::{AuthUser, CoachUser};
use crate::models::{
    BodyWeight, ClientLink, CoachLink, DayQuery, FoodEntry, HealthProfile, Invite, LastMessage,
    MyCoach, NewRoutine, PageQuery, Routine, Workout, WorkoutDetail,
};
use crate::nutrition::{food_of, health_of, save_targets, weights_of};
use crate::passwords::{fits, valid_email};
use crate::routines::{add_routine, edit_routine, remove_routine, routines_of};
use crate::state::{
    ApiResult, Db, all_rows, allow, bad_request, change_own, col, count_rows, internal, one_row,
    set_user,
};
use crate::workouts::{workout_detail, workouts_of};

// A duplicate key: one of the filtered unique indexes (schema.sql) caught a race or a second PT
pub fn duplicate(e: &tiberius::error::Error) -> bool {
    matches!(e, tiberius::error::Error::Server(s) if s.code() == 2627 || s.code() == 2601)
}

// "First Last", or the email when they gave no name
pub fn name_of(r: &tiberius::Row, email: &str) -> String {
    let name = [r.get::<&str, _>("FirstName"), r.get("LastName")]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
    if name.is_empty() {
        email.to_string()
    } else {
        name
    }
}

const CANT_INVITE: &str =
    "You can't invite them: they're already your client, or they ended coaching with you.";

pub async fn invite_client(
    CoachUser(coach_id, mut db): CoachUser,
    Json(i): Json<Invite>,
) -> ApiResult<StatusCode> {
    let email = i.email.trim().to_lowercase();
    if !fits(&email, 256) || !valid_email(&email) {
        return Err(bad_request("Enter a valid email address."));
    }
    let me = member_row(&mut db, coach_id).await?;
    if col::<&str>(&me, "Email")? == email {
        return Err(bad_request("You can't invite yourself."));
    }
    // 20 at once, then one more an hour: a PT can't spray invites at every address they can think of
    if !allow(&mut db, &format!("invite:{coach_id}"), 3600, 20).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "You've sent a lot of invites. Try again in an hour.".into(),
        ));
    }
    // Nothing is made while an invite to this email is waiting, while its member is this PT's client,
    // or after they ended a link with this PT (the block). Those two go by the member's account, not
    // the email the link began with: they may have changed it since. A waiting invite answers 200 like
    // a new one, and a stranger's email can never be anything else, so the answer never says whether
    // an email has an account
    let made = db
        .execute(
            "INSERT INTO dbo.Coaching (CoachId, Email)
             SELECT @P1, @P2
             WHERE NOT EXISTS (
                 SELECT 1 FROM dbo.Coaching c
                 WHERE c.CoachId = @P1
                   AND ((c.Status = 'invited' AND c.Email = @P2)
                     OR (c.ClientId = (SELECT Id FROM dbo.Users WHERE Email = @P2)
                         AND (c.Status = 'active' OR (c.Status = 'ended' AND c.EndedBy = c.ClientId)))))",
            &[&coach_id, &email],
        )
        .await;
    let made = match made {
        Ok(r) => r.total(),
        // Two taps at once: the unique index kept one invite, which is all we wanted
        Err(e) if duplicate(&e) => return Ok(StatusCode::OK),
        Err(e) => return Err(internal(e)),
    };
    // Nothing made because the email is this PT's client, or one who ended it with them. Said out loud,
    // as an invite that never showed up in their list would tell them anyway. Asked of the block itself,
    // not "no invite waiting": one declined since the INSERT would otherwise read as a block
    if made == 0
        && count_rows(
            &mut db,
            "SELECT COUNT(*) FROM dbo.Coaching c
             WHERE c.CoachId = @P1
               AND c.ClientId = (SELECT Id FROM dbo.Users WHERE Email = @P2)
               AND (c.Status = 'active' OR (c.Status = 'ended' AND c.EndedBy = c.ClientId))",
            &[&coach_id, &email],
        )
        .await?
            > 0
    {
        return Err((StatusCode::CONFLICT, CANT_INVITE.into()));
    }
    Ok(StatusCode::OK)
}

// The PT's Clients tab: waiting invites (email only) and active clients
pub async fn list_clients(
    CoachUser(coach_id, mut db): CoachUser,
) -> ApiResult<Json<Vec<ClientLink>>> {
    let rows = all_rows(
        &mut db,
        "SELECT c.Id, c.Email, c.Status, COALESCE(c.AcceptedAt, c.CreatedAt) AS Since,
                u.FirstName, u.LastName
         FROM dbo.Coaching c
         LEFT JOIN dbo.Users u ON u.Id = c.ClientId
         WHERE c.CoachId = @P1 AND c.Status IN ('invited', 'active')
         ORDER BY c.Status, c.Email",
        &[&coach_id],
    )
    .await?;
    rows.iter()
        .map(|r| {
            let email = col::<&str>(r, "Email")?.to_string();
            let status = col::<&str>(r, "Status")?.to_string();
            Ok(ClientLink {
                id: col(r, "Id")?,
                name: (status == "active").then(|| name_of(r, &email)),
                email,
                status,
                since: col::<NaiveDateTime>(r, "Since")?.and_utc(),
            })
        })
        .collect::<ApiResult<Vec<_>>>()
        .map(Json)
}

// Invites to this member's email from PTs who still are one, and their PT now. The PT now is shown
// even if they deactivated their account, so the member can still see and end the link. And the PTs
// they had whose messages they still keep
pub async fn my_coach(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<MyCoach>> {
    let rows = all_rows(
        &mut db,
        "SELECT c.Id, c.Status, COALESCE(c.AcceptedAt, c.CreatedAt) AS Since, c.EndedAt,
                pt.FirstName, pt.LastName, pt.Email, m.FromCoach, m.Body, m.SentAt
         FROM dbo.Coaching c
         JOIN dbo.Users me ON me.Id = @P1
         JOIN dbo.Users pt ON pt.Id = c.CoachId
         OUTER APPLY (SELECT TOP 1 FromCoach, Body, SentAt FROM dbo.Messages
                      WHERE LinkId = c.Id ORDER BY Id DESC) m
         WHERE (c.Status = 'active' AND c.ClientId = @P1)
            OR (c.Status = 'ended' AND c.ClientId = @P1 AND m.Body IS NOT NULL)
            OR (c.Status = 'invited' AND c.Email = me.Email AND pt.IsCoach = 1 AND pt.Active = 1)
         ORDER BY c.CreatedAt",
        &[&user_id],
    )
    .await?;
    let mut out = MyCoach {
        invites: vec![],
        active: None,
        past: vec![],
    };
    for r in &rows {
        let link = CoachLink {
            id: col(r, "Id")?,
            name: name_of(r, col(r, "Email")?),
            since: col::<NaiveDateTime>(r, "Since")?.and_utc(),
            ended_at: r.get::<NaiveDateTime, _>("EndedAt").map(|t| t.and_utc()),
            last: match r.get::<&str, _>("Body") {
                Some(text) => Some(LastMessage {
                    mine: !col::<bool>(r, "FromCoach")?,
                    text: text.to_string(),
                    sent_at: col::<NaiveDateTime>(r, "SentAt")?.and_utc(),
                }),
                None => None,
            },
        };
        match col::<&str>(r, "Status")? {
            "active" => out.active = Some(link),
            "ended" => out.past.push(link),
            _ => out.invites.push(link),
        }
    }
    Ok(Json(out))
}

pub async fn accept_coach(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    // Only an invite to this member's own email, from someone who is still a PT
    let accepted = db
        .execute(
            "UPDATE c SET ClientId = @P2, Status = 'active', AcceptedAt = SYSUTCDATETIME()
             FROM dbo.Coaching c
             JOIN dbo.Users me ON me.Id = @P2 AND me.Email = c.Email
             JOIN dbo.Users pt ON pt.Id = c.CoachId AND pt.IsCoach = 1 AND pt.Active = 1
             WHERE c.Id = @P1 AND c.Status = 'invited'",
            &[&id, &user_id],
        )
        .await
        .map(|r| r.total());
    match accepted {
        Ok(1) => Ok(StatusCode::OK),
        Ok(_) => Err((StatusCode::NOT_FOUND, "Invite not found.".into())),
        // UX_Coaching_OneActive: they have a PT already
        Err(e) if duplicate(&e) => Err((
            StatusCode::CONFLICT,
            "You already have a PT. End that first, in the PT tab.".into(),
        )),
        Err(e) => Err(internal(e)),
    }
}

pub async fn decline_coach(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    change_own(
        &mut db,
        "UPDATE c SET Status = 'declined', EndedAt = SYSUTCDATETIME()
         FROM dbo.Coaching c JOIN dbo.Users me ON me.Id = @P2 AND me.Email = c.Email
         WHERE c.Id = @P1 AND c.Status = 'invited'",
        &[&id, &user_id],
        "Invite not found.",
    )
    .await?;
    Ok(StatusCode::OK)
}

// The client ends it: EndedBy = the client, which also stops this PT inviting them again
pub async fn end_coach(
    AuthUser(user_id, mut db): AuthUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    change_own(
        &mut db,
        "UPDATE dbo.Coaching SET Status = 'ended', EndedAt = SYSUTCDATETIME(), EndedBy = @P2
         WHERE Id = @P1 AND ClientId = @P2 AND Status = 'active'",
        &[&id, &user_id],
        "You don't have that PT.",
    )
    .await?;
    Ok(StatusCode::OK)
}

// The PT cancels a waiting invite or ends a link. EndedBy = the PT, so it doesn't block them
pub async fn end_client(
    CoachUser(coach_id, mut db): CoachUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    change_own(
        &mut db,
        "UPDATE dbo.Coaching SET Status = 'ended', EndedAt = SYSUTCDATETIME(), EndedBy = @P2
         WHERE Id = @P1 AND CoachId = @P2 AND Status IN ('invited', 'active')",
        &[&id, &coach_id],
        "Client not found.",
    )
    .await?;
    Ok(StatusCode::OK)
}

// A PT acting on a client: every /coach/clients/{id}/… route below starts here. It checks the link is
// this PT's and active and the client's account is open, then tags the connection as the client. From
// then on row-level security shows only that client's rows, as on their own requests. Coaching has
// none, so the check itself works untagged. Every refusal reads the same
async fn as_client(db: &mut Db, coach_id: i32, link: i32) -> ApiResult<i32> {
    let row = one_row(
        db,
        "SELECT c.ClientId
         FROM dbo.Coaching c JOIN dbo.Users u ON u.Id = c.ClientId AND u.Active = 1
         WHERE c.Id = @P1 AND c.CoachId = @P2 AND c.Status = 'active'",
        &[&link, &coach_id],
    )
    .await?
    .ok_or((StatusCode::NOT_FOUND, "Client not found.".to_string()))?;
    let client_id = col(&row, "ClientId")?;
    set_user(db, client_id).await.map_err(internal)?;
    Ok(client_id)
}

pub async fn client_routines(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
) -> ApiResult<Json<Vec<Routine>>> {
    let client = as_client(&mut db, coach_id, link).await?;
    routines_of(&mut db, client).await.map(Json)
}

pub async fn add_client_routine(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
    Json(r): Json<NewRoutine>,
) -> ApiResult<StatusCode> {
    let client = as_client(&mut db, coach_id, link).await?;
    add_routine(&mut db, client, &r, None).await?;
    Ok(StatusCode::CREATED)
}

// Any of the client's routines, not only the ones the PT added
pub async fn edit_client_routine(
    CoachUser(coach_id, mut db): CoachUser,
    Path((link, id)): Path<(i32, i32)>,
    Json(r): Json<NewRoutine>,
) -> ApiResult<StatusCode> {
    let client = as_client(&mut db, coach_id, link).await?;
    edit_routine(&mut db, client, id, &r).await?;
    Ok(StatusCode::OK)
}

pub async fn remove_client_routine(
    CoachUser(coach_id, mut db): CoachUser,
    Path((link, id)): Path<(i32, i32)>,
) -> ApiResult<StatusCode> {
    let client = as_client(&mut db, coach_id, link).await?;
    remove_routine(&mut db, client, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

// Their goal, targets and latest weight
pub async fn client_targets(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
) -> ApiResult<Json<Option<HealthProfile>>> {
    let client = as_client(&mut db, coach_id, link).await?;
    let p = health_of(&mut db, client).await?;
    Ok(Json(p.map(HealthProfile::without_answers)))
}

pub async fn set_client_targets(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
    Json(p): Json<HealthProfile>,
) -> ApiResult<StatusCode> {
    let client = as_client(&mut db, coach_id, link).await?;
    save_targets(&mut db, client, p).await?;
    Ok(StatusCode::NO_CONTENT)
}

// To look at, not to change: their workouts, food log and weigh-ins. Water, measurements and the
// photo have no route here, so they stay the client's own
pub async fn client_workouts(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
    Query(q): Query<PageQuery>,
) -> ApiResult<Json<Vec<Workout>>> {
    let client = as_client(&mut db, coach_id, link).await?;
    workouts_of(&mut db, client, q.offset).await.map(Json)
}

pub async fn client_workout(
    CoachUser(coach_id, mut db): CoachUser,
    Path((link, id)): Path<(i32, i32)>,
) -> ApiResult<Json<WorkoutDetail>> {
    let client = as_client(&mut db, coach_id, link).await?;
    workout_detail(&mut db, client, id).await.map(Json)
}

pub async fn client_food(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
    Query(q): Query<DayQuery>,
) -> ApiResult<Json<Vec<FoodEntry>>> {
    let client = as_client(&mut db, coach_id, link).await?;
    food_of(&mut db, client, q.date).await.map(Json)
}

pub async fn client_weights(
    CoachUser(coach_id, mut db): CoachUser,
    Path(link): Path<i32>,
) -> ApiResult<Json<Vec<BodyWeight>>> {
    let client = as_client(&mut db, coach_id, link).await?;
    weights_of(&mut db, client).await.map(Json)
}
