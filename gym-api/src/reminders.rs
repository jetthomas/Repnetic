// Reminders to train and to weigh in: a phone notification (push.rs) at the hour the member picked, in
// their own time zone, unless they've already done it that day
use std::sync::Arc;

use axum::{Json, http::StatusCode};
use chrono::{DateTime, Datelike, Days, Duration, NaiveDate, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;
use serde_json::{Value, json};

use crate::extractors::AuthUser;
use crate::models::{Reminders, TrainReminder, WeighReminder};
use crate::push::{REMINDER_KEPT, SENDING, devices_of, send};
use crate::state::{
    ApiResult, AppState, Db, all_rows, bad_request, col, connect, count_rows, internal, one_row,
    set_user,
};
use crate::text::{Language, fill, speaking_during, t};

const EVERY_DAY: &str = "1234567";

// `hour` o'clock on that day, there. An hour the clocks skip in spring is the one after it
fn at(zone: Tz, day: NaiveDate, hour: i32) -> Option<DateTime<Utc>> {
    let wall = day.and_hms_opt(u32::try_from(hour).ok()?, 0, 0)?;
    zone.from_local_datetime(&wall)
        .earliest()
        .or_else(|| {
            zone.from_local_datetime(&(wall + Duration::hours(1)))
                .earliest()
        })
        .map(|t| t.to_utc())
}

// The first of `days` ("135" = Monday, Wednesday, Friday) at `hour`, after `now`
fn next_at(zone: Tz, days: &str, hour: i32, now: DateTime<Utc>) -> Option<DateTime<Utc>> {
    let today = now.with_timezone(&zone).date_naive();
    // Up to the same day next week, when today's has gone by
    (0..=7)
        .filter_map(|n| today.checked_add_days(Days::new(n)))
        .filter(|day| days.contains(&day.weekday().number_from_monday().to_string()))
        .filter_map(|day| at(zone, day, hour))
        .find(|t| *t > now)
}

pub async fn get_reminders(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Reminders>> {
    let mut found = Reminders {
        train: None,
        weigh: None,
        zone: String::new(),
        lb: false,
    };
    for r in all_rows(
        &mut db,
        "SELECT Kind, Days, AtHour FROM dbo.Reminders WHERE UserId = @P1",
        &[&user_id],
    )
    .await?
    {
        let hour = col(&r, "AtHour")?;
        if col::<&str>(&r, "Kind")? == "train" {
            let days = col::<&str>(&r, "Days")?.to_string();
            found.train = Some(TrainReminder { days, hour });
        } else {
            found.weigh = Some(WeighReminder { hour });
        }
    }
    Ok(Json(found))
}

// Both reminders as the member has them now; one left out is off.
// shortcut: they keep the time zone of the phone that saved them, so someone who travels saves them
// again there. Send the zone each time the app opens (add_push) if members ask
pub async fn put_reminders(
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<Reminders>,
) -> ApiResult<StatusCode> {
    let zone: Tz = r.zone.parse().map_err(|_| bad_request(t("push.badZone")))?;
    let wanted = [
        ("train", r.train.map(|t| (t.days, t.hour))),
        ("weigh", r.weigh.map(|w| (EVERY_DAY.to_string(), w.hour))),
    ];
    let mut rows = Vec::new();
    for (kind, reminder) in wanted {
        let next = match &reminder {
            None => None,
            Some((days, hour)) => {
                // In order and each once, so 1 to 7 of them
                let one_each = days.as_bytes().windows(2).all(|two| two[0] < two[1]);
                if days.is_empty() || !one_each || !days.chars().all(|d| ('1'..='7').contains(&d)) {
                    return Err(bad_request(t("push.pickDays")));
                }
                if !(0..=23).contains(hour) {
                    return Err(bad_request(t("push.pickTime")));
                }
                next_at(zone, days, *hour, Utc::now()).map(|t| t.naive_utc())
            }
        };
        let (days, hour) = reminder.unwrap_or_default();
        rows.push((kind, days, hour, next));
    }
    for (kind, days, hour, next) in rows {
        // Locked like put_health's row, so two saves at once can't both INSERT
        db.execute(
            "SET XACT_ABORT ON;
             BEGIN TRANSACTION;
             DELETE FROM dbo.Reminders WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @P1 AND Kind = @P2;
             IF @P7 IS NOT NULL
                INSERT INTO dbo.Reminders (UserId, Kind, Days, AtHour, Zone, Lb, NextAt)
                VALUES (@P1, @P2, @P3, @P4, @P5, @P6, @P7);
             COMMIT;",
            &[&user_id, &kind, &days, &hour, &zone.name(), &r.lb, &next],
        )
        .await
        .map_err(internal)?;
    }
    Ok(StatusCode::NO_CONTENT)
}

struct Due {
    user_id: i32,
    kind: String,
    zone: Tz,
    lb: bool,
}

// Sends every reminder whose time has come. Moving NextAt on is what claims one, so when several API
// processes look at once only one of them sends it
pub async fn send_due(state: &Arc<AppState>) -> ApiResult<()> {
    let mut db = connect(state).await.map_err(internal)?;
    loop {
        let rows = all_rows(
            &mut db,
            "SELECT TOP (500) UserId, Kind, Days, AtHour, Zone, Lb, NextAt FROM dbo.Reminders
             WHERE NextAt <= SYSUTCDATETIME() ORDER BY NextAt",
            &[],
        )
        .await?;
        for r in &rows {
            let (user_id, kind): (i32, &str) = (col(r, "UserId")?, col(r, "Kind")?);
            let (zone, days): (&str, &str) = (col(r, "Zone")?, col(r, "Days")?);
            let hour = col(r, "AtHour")?;
            let was: NaiveDateTime = col(r, "NextAt")?;
            let now = Utc::now();
            let readable = zone
                .parse::<Tz>()
                .ok()
                .and_then(|zone| Some((zone, next_at(zone, days, hour, now)?)));
            // One that can't be read (a time zone dropped in an update, say) is put off a day, or it
            // would be first in line each minute and nobody after it would get theirs
            let next = readable
                .map_or(now + Duration::days(1), |(_, next)| next)
                .naive_utc();
            let claimed = db
                .execute(
                    "UPDATE dbo.Reminders SET NextAt = @P4
                     WHERE UserId = @P1 AND Kind = @P2 AND NextAt = @P3",
                    &[&user_id, &kind, &was, &next],
                )
                .await
                .map_err(internal)?
                .total();
            let Some((zone, _)) = readable else {
                internal(format!(
                    "a {kind} reminder can't be read: {zone:?}, days {days:?}"
                ));
                continue;
            };
            // An hour late, after the API was down, is no use to them: wait for the next one
            if claimed == 1 && now.naive_utc() - was < Duration::hours(1) {
                let state = state.clone();
                let due = Due {
                    user_id,
                    kind: kind.to_string(),
                    zone,
                    lb: col(r, "Lb")?,
                };
                tokio::spawn(async move {
                    if let Ok(_place) = SENDING.acquire().await {
                        // Logged where it failed (internal)
                        let _ = remind(&state, &due).await;
                    }
                });
            }
        }
        if rows.len() < 500 {
            return Ok(());
        }
    }
}

async fn remind(state: &Arc<AppState>, due: &Due) -> ApiResult<()> {
    let mut db = connect(state).await.map_err(internal)?;
    let devices = devices_of(&mut db, due.user_id, false).await?;
    if devices.is_empty() {
        return Ok(());
    }
    // Their own rows only, as for one of their own requests
    set_user(&mut db, due.user_id).await.map_err(internal)?;
    let today = Utc::now().with_timezone(&due.zone).date_naive();
    let language = one_row(
        &mut db,
        "SELECT Language FROM dbo.Users WHERE Id = @P1",
        &[&due.user_id],
    )
    .await?
    .as_ref()
    .and_then(Language::saved);
    let text = speaking_during(language, async {
        if due.kind == "train" {
            train_text(&mut db, due, today).await
        } else {
            weigh_text(&mut db, due, today).await
        }
    })
    .await?;
    match text {
        Some(text) => send(state, &mut db, devices, &due.kind, REMINDER_KEPT, &text).await,
        None => Ok(()), // done already
    }
}

// None when they've trained today, or are training now
async fn train_text(db: &mut Db, due: &Due, today: NaiveDate) -> ApiResult<Option<Value>> {
    let midnight = at(due.zone, today, 0)
        .ok_or_else(|| internal("no midnight there today"))?
        .naive_utc();
    let done = count_rows(
        db,
        "SELECT (SELECT COUNT(*) FROM dbo.Workouts WHERE UserId = @P1 AND [Date] >= @P2)
              + (SELECT COUNT(*) FROM dbo.WorkoutDrafts WHERE UserId = @P1 AND Body IS NOT NULL
                   AND UpdatedAt > DATEADD(HOUR, -3, SYSUTCDATETIME()))",
        &[&due.user_id, &midnight],
    )
    .await?;
    if done > 0 {
        return Ok(None);
    }
    // The dashboard's Up next (nextRoutine.js): the first one never done, else the one done longest ago
    let routine = one_row(
        db,
        "SELECT TOP 1 r.Name, (SELECT COUNT(*) FROM dbo.RoutineExercises e WHERE e.RoutineId = r.Id) AS Exercises
         FROM dbo.Routines r
         WHERE r.UserId = @P1 AND EXISTS (SELECT 1 FROM dbo.RoutineExercises e WHERE e.RoutineId = r.Id)
         ORDER BY (SELECT MAX(w.[Date]) FROM dbo.Workouts w
                   WHERE w.UserId = @P1 AND TRIM(w.Name) = TRIM(r.Name)), r.Name, r.Id",
        &[&due.user_id],
    )
    .await?;
    let body = match routine {
        Some(r) => {
            let n: i32 = col(&r, "Exercises")?;
            let name = col::<&str>(&r, "Name")?;
            let key = if n == 1 { "push.nextOne" } else { "push.next" };
            fill(key, &[("routine", &name), ("n", &n)])
        }
        None => t("push.startWorkout").to_string(),
    };
    Ok(Some(
        json!({ "title": t("push.train"), "body": body, "remind": "train" }),
    ))
}

// None when they've weighed in today
async fn weigh_text(db: &mut Db, due: &Due, today: NaiveDate) -> ApiResult<Option<Value>> {
    let last = one_row(
        db,
        "SELECT TOP 1 [Date], Kg FROM dbo.BodyWeights WHERE UserId = @P1 ORDER BY [Date] DESC",
        &[&due.user_id],
    )
    .await?;
    let body = match last {
        Some(r) if col::<NaiveDate>(&r, "Date")? >= today => return Ok(None),
        Some(r) => fill(
            "push.lastWeight",
            &[("weight", &weight(col(&r, "Kg")?, due.lb))],
        ),
        None => t("push.logWeight").to_string(),
    };
    Ok(Some(
        json!({ "title": t("push.weigh"), "body": body, "remind": "weigh" }),
    ))
}

// As the app shows it (fromKg in units.js): lb to a tenth, kg to a hundredth, no zeros at the end
fn weight(kg: f64, lb: bool) -> String {
    let shown = if lb {
        format!("{} lb", (kg / 0.45359237 * 10.0).round() / 10.0)
    } else {
        format!("{} kg", (kg * 100.0).round() / 100.0)
    };
    shown.replace('.', t("push.decimalPoint"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(s: &str) -> DateTime<Utc> {
        s.parse().unwrap()
    }

    #[test]
    fn the_next_reminder_is_at_the_members_own_hour() {
        let sydney: Tz = "Australia/Sydney".parse().unwrap();
        // Wednesday 23 December 2026, 5 pm there (UTC+11 in summer): today at 6, then Friday's
        let now = utc("2026-12-23T06:00:00Z");
        assert_eq!(
            next_at(sydney, "135", 18, now),
            Some(utc("2026-12-23T07:00:00Z"))
        );
        assert_eq!(
            next_at(sydney, "135", 18, utc("2026-12-23T07:00:00Z")),
            Some(utc("2026-12-25T07:00:00Z")),
            "never the one just sent"
        );
        // Only today's day, already gone by: next week
        assert_eq!(
            next_at(sydney, "3", 9, now),
            Some(utc("2026-12-29T22:00:00Z"))
        );
        // The clocks go forward at 2 am on Sunday 4 October 2026: 2 becomes 3, and 9 am stays 9 am
        let before = utc("2026-10-03T02:00:00Z");
        assert_eq!(
            next_at(sydney, "7", 2, before),
            Some(utc("2026-10-03T16:00:00Z"))
        );
        assert_eq!(
            next_at(sydney, "7", 9, before),
            Some(utc("2026-10-03T22:00:00Z"))
        );
    }

    #[test]
    fn a_weight_reads_as_the_app_shows_it() {
        assert_eq!(weight(74.2, false), "74.2 kg");
        assert_eq!(weight(74.0, false), "74 kg");
        assert_eq!(weight(74.2, true), "163.6 lb");
    }
}
