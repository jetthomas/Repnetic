// Emails that didn't go, and the owner's email about them each morning (ERROR_MAIL_TO)
use lettre::{Message, message::header};

use crate::dates::Moment;
use crate::state::{
    ApiResult, AppState, Db, all_rows, allow, col, connect, insert_id, internal, one_row,
    send_mail_reply_to,
};
use crate::text::{ENGLISH, fill, speaking, t};

// GYM_TZ, as jiff names it
const GYM_ZONE: &str = "Australia/Sydney";
// In that zone. The hourly job sends it, so it comes between 7 and 8
const HOUR: i8 = 7;
const LISTED: i32 = 50;
// Ones the report may name: not those a retry may still get through (MAIL_RETRIES), and of the held back
// ones only members', as anyone may type any address into "Forgot password?"
const MISSED: &str = "FROM dbo.MissedMail m WHERE m.At < DATEADD(MINUTE, -15, SYSUTCDATETIME())
    AND (m.Held = 0 OR EXISTS (SELECT 1 FROM dbo.Users u WHERE u.Email = m.Email))";

// Kept from the first failed try, not the last, so a restart between tries doesn't lose it. Its id, to
// forget it if a later try works; None if the database can't be reached either (logged)
pub async fn note(state: &AppState, msg: &Message, why: &str) -> Option<i32> {
    let to = msg.envelope().to().first()?.to_string();
    let subject = msg.headers().get::<header::Subject>()?;
    let subject: &str = subject.as_ref();
    let mut db = connect(state).await.map_err(internal).ok()?;
    insert_id(
        &mut db,
        "INSERT INTO dbo.MissedMail (Email, Subject, Why) OUTPUT INSERTED.Id
         VALUES (@P1, LEFT(@P2, 200), LEFT(@P3, 300))",
        &[&to, &subject, &why],
    )
    .await
    .ok()
}

pub async fn forget(state: &AppState, id: i32) {
    if let Ok(mut db) = connect(state).await.map_err(internal) {
        let _ = db
            .execute("DELETE FROM dbo.MissedMail WHERE Id = @P1", &[&id])
            .await
            .map_err(internal);
    }
}

// One may_mail held back. For any address, member's or not, so its time doesn't tell which
pub async fn note_held(db: &mut Db, kind: &str, email: &str, why: &'static str) {
    let (subject, why) = speaking(Some(ENGLISH), || {
        let subject = if kind == "forgot" {
            "mail.resetSubject"
        } else {
            "mail.verifySubject"
        };
        (t(subject), t(why))
    });
    let _ = db
        .execute(
            "INSERT INTO dbo.MissedMail (Email, Subject, Why, Held) VALUES (@P1, @P2, @P3, 1)",
            &[&email, &subject, &why],
        )
        .await
        .map_err(internal);
}

// Once a day from HOUR, even with nothing to say: a wrong mail password stops this email too, so a
// morning without one is the warning. If it can't be sent, the next hour (or restart) tries again
pub async fn morning_report(state: &AppState, now: Moment) -> ApiResult<()> {
    let mut db = connect(state).await.map_err(internal)?;
    db.execute(
        "DELETE FROM dbo.MissedMail WHERE At < DATEADD(DAY, -7, SYSUTCDATETIME())",
        &[],
    )
    .await
    .map_err(internal)?;
    let local = now.0.in_tz(GYM_ZONE).map_err(internal)?;
    let Some(to) = &state.error_mail_to else {
        return Ok(());
    };
    let today = format!("mail-report:{}", local.date());
    if local.hour() < HOUR || !allow(&mut db, &today, 86_400, 1).await? {
        return Ok(());
    }
    let sent = send_report(state, &mut db, to).await;
    if sent.is_err() {
        db.execute("DELETE FROM dbo.RateLimits WHERE Bucket = @P1", &[&today])
            .await
            .map_err(internal)?;
    }
    sent
}

async fn send_report(state: &AppState, db: &mut Db, to: &str) -> ApiResult<()> {
    let all = one_row(
        db,
        &format!("SELECT COUNT(*) AS N, ISNULL(MAX(m.Id), 0) AS LastId {MISSED}"),
        &[],
    )
    .await?
    .ok_or_else(|| internal("no count"))?;
    let (n, last): (i32, i32) = (col(&all, "N")?, col(&all, "LastId")?);
    // Someone who asked three times is one line
    let rows = all_rows(
        db,
        &format!(
            "SELECT TOP {LISTED} m.Email, m.Subject, m.Why, COUNT(*) AS Times, MAX(m.At) AS LastAt
             {MISSED} AND m.Id <= @P1 GROUP BY m.Email, m.Subject, m.Why ORDER BY LastAt DESC"
        ),
        &[&last],
    )
    .await?;
    let mut list = Vec::new();
    let mut shown = 0;
    for r in &rows {
        let at = col::<Moment>(r, "LastAt")?;
        let times: i32 = col(r, "Times")?;
        shown += times;
        list.push(fill(
            "owner.missedLine",
            &[
                ("email", &col::<&str>(r, "Email")?),
                ("subject", &col::<&str>(r, "Subject")?),
                (
                    "at",
                    &at.0
                        .in_tz(GYM_ZONE)
                        .map_err(internal)?
                        .strftime("%a %-d %b, %-I:%M %P"),
                ),
                ("times", &times),
                ("why", &col::<&str>(r, "Why")?),
            ],
        ));
    }
    if n > shown {
        list.push(fill("owner.missedMore", &[("n", &(n - shown))]));
    }
    let (subject, body) = if n == 0 {
        (
            t("owner.noneMissedSubject").to_string(),
            t("owner.noneMissed").to_string(),
        )
    } else {
        (
            fill("owner.missedSubject", &[("n", &n)]),
            fill("owner.missed", &[("n", &n), ("list", &list.join("\n\n"))]),
        )
    };
    let body = format!("{body}\n\n{}", t("owner.missedEnd"));
    send_mail_reply_to(state, to, None, subject, body)
        .await
        .map_err(|e| internal(format!("morning report: {e}")))?;
    // Told once; what the report couldn't name goes after 7 days
    db.execute(&format!("DELETE m {MISSED} AND m.Id <= @P1"), &[&last])
        .await
        .map_err(internal)?;
    Ok(())
}
