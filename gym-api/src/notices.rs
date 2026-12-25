// What's new (a pop-up each member sees once) and What's coming up (a list under Account > Help).
// Admins post both from Admin > Overview, so telling members about a release needs no redeploy.
// GET /account carries the live announcement to the member (auth.rs get_profile)
use axum::{Json, extract::Path, http::StatusCode};
use chrono::NaiveDateTime;
use tiberius::Row;

use crate::extractors::{AdminUser, AuthUser};
use crate::models::{NewNotice, Notice, SeenNotice};
use crate::passwords::{fits, plain};
use crate::state::{ApiResult, all_rows, bad_request, col, internal, one_row};
use crate::text::{fill, t};

const TITLE_MAX: usize = 80; // the columns' sizes in sql/schema.sql
const ANNOUNCEMENT_MAX: usize = 500;
const UPCOMING_MAX: usize = 200;

// Trimmed title and text. An announcement's text may run over lines; an upcoming item's is one line
pub fn check_notice(n: &NewNotice, max: usize, lines: bool) -> Result<(String, String), String> {
    let (title, body) = (n.title.trim(), n.body.trim());
    if title.is_empty() || body.is_empty() {
        return Err(t("notices.bothBoxes").into());
    }
    if !fits(title, TITLE_MAX) {
        return Err(fill("notices.titleLength", &[("max", &TITLE_MAX)]));
    }
    if !fits(body, max) {
        return Err(fill("notices.length", &[("max", &max)]));
    }
    if !plain(title, false) || !plain(body, lines) {
        return Err(t("notices.hidden").into());
    }
    Ok((title.to_string(), body.to_string()))
}

fn notice_of(row: &Row) -> ApiResult<Notice> {
    Ok(Notice {
        id: col(row, "Id")?,
        title: col::<&str>(row, "Title")?.to_string(),
        body: col::<&str>(row, "Body")?.to_string(),
        posted_at: row
            .try_get::<NaiveDateTime, _>("PostedAt")
            .ok()
            .flatten()
            .map(|t| t.and_utc()),
    })
}

// The live one, or null
pub async fn get_announcement(AdminUser(_, mut db): AdminUser) -> ApiResult<Json<Option<Notice>>> {
    let row = one_row(
        &mut db,
        "SELECT TOP 1 Id, Title, Body, PostedAt FROM dbo.Announcements
         WHERE EndedAt IS NULL ORDER BY Id DESC",
        &[],
    )
    .await?;
    Ok(Json(row.as_ref().map(notice_of).transpose()?))
}

// Replaces the live one: only the newest is shown
pub async fn post_announcement(
    AdminUser(_, mut db): AdminUser,
    Json(n): Json<NewNotice>,
) -> ApiResult<(StatusCode, Json<Notice>)> {
    let (title, body) = check_notice(&n, ANNOUNCEMENT_MAX, true).map_err(bad_request)?;
    let row = one_row(
        &mut db,
        "INSERT INTO dbo.Announcements (Title, Body)
         OUTPUT INSERTED.Id, INSERTED.Title, INSERTED.Body, INSERTED.PostedAt
         VALUES (@P1, @P2)",
        &[&title, &body],
    )
    .await?
    .ok_or_else(|| internal("insert returned nothing"))?;
    Ok((StatusCode::CREATED, Json(notice_of(&row)?)))
}

// Members who haven't seen it yet won't
pub async fn end_announcement(AdminUser(_, mut db): AdminUser) -> ApiResult<StatusCode> {
    db.execute(
        "UPDATE dbo.Announcements SET EndedAt = SYSUTCDATETIME() WHERE EndedAt IS NULL",
        &[],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

// The member closed it. Never goes back, so an old phone sending an older id can't show a seen one again
pub async fn see_announcement(
    AuthUser(user_id, mut db): AuthUser,
    Json(s): Json<SeenNotice>,
) -> ApiResult<StatusCode> {
    db.execute(
        "UPDATE dbo.Users SET SeenAnnouncement = @P1
         WHERE Id = @P2 AND (SeenAnnouncement IS NULL OR SeenAnnouncement < @P1)",
        &[&s.id, &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_upcoming(AuthUser(_, mut db): AuthUser) -> ApiResult<Json<Vec<Notice>>> {
    let rows = all_rows(
        &mut db,
        "SELECT Id, Title, Body FROM dbo.UpcomingFeatures ORDER BY Id",
        &[],
    )
    .await?;
    Ok(Json(rows.iter().map(notice_of).collect::<ApiResult<_>>()?))
}

pub async fn add_upcoming(
    AdminUser(_, mut db): AdminUser,
    Json(n): Json<NewNotice>,
) -> ApiResult<(StatusCode, Json<Notice>)> {
    let (title, body) = check_notice(&n, UPCOMING_MAX, false).map_err(bad_request)?;
    let row = one_row(
        &mut db,
        "INSERT INTO dbo.UpcomingFeatures (Title, Body)
         OUTPUT INSERTED.Id, INSERTED.Title, INSERTED.Body
         VALUES (@P1, @P2)",
        &[&title, &body],
    )
    .await?
    .ok_or_else(|| internal("insert returned nothing"))?;
    Ok((StatusCode::CREATED, Json(notice_of(&row)?)))
}

pub async fn delete_upcoming(
    AdminUser(_, mut db): AdminUser,
    Path(id): Path<i32>,
) -> ApiResult<StatusCode> {
    let gone = db
        .execute("DELETE FROM dbo.UpcomingFeatures WHERE Id = @P1", &[&id])
        .await
        .map_err(internal)?
        .total();
    if gone == 0 {
        return Err((StatusCode::NOT_FOUND, t("notices.gone").into()));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notices_are_checked() {
        let n = |title: &str, body: &str| NewNotice {
            title: title.into(),
            body: body.into(),
        };
        assert_eq!(
            check_notice(&n("  Grams  ", " Log food in grams.\nTry it. "), 500, true),
            Ok(("Grams".into(), "Log food in grams.\nTry it.".into()))
        );
        assert!(check_notice(&n("Grams", "   "), 500, true).is_err());
        assert!(check_notice(&n(&"x".repeat(81), "ok"), 500, true).is_err());
        assert!(check_notice(&n("ok", &"x".repeat(201)), 200, false).is_err());
        assert!(
            check_notice(&n("ok", "two\nlines"), 200, false).is_err(),
            "one line only"
        );
        assert!(check_notice(&n("bad\u{202E}", "ok"), 500, true).is_err());
    }
}
