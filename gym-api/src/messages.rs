// Messages between a PT and their client (KAN-28). {id} in every path is the link (dbo.Coaching.Id),
// and the same routes serve both ends of it
use std::{
    collections::HashMap,
    sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use axum::{
    Json,
    extract::{Path, Query, State},
    http::{StatusCode, request::Parts},
};
use chrono::{NaiveDateTime, Utc};
use tiberius::Row;
use tokio::sync::{Semaphore, watch};

use crate::auth::member_row;
use crate::coaching::{duplicate, name_of};
use crate::extractors::{AuthUser, authenticate};
use crate::models::{
    Chat, ChatQuery, EditMessage, Message, NewMessage, News, ReadUpTo, Report, Unread,
};
use crate::passwords::{fits, plain};
use crate::push::announce;
use crate::state::{
    ApiResult, AppState, Db, IN_FLIGHT, PerClient, all_rows, allow, bad_request, change_own, col,
    internal, one_row, send_mail_reply_to,
};

const PAGE: usize = 50;
const NO_CHAT: &str = "This chat has ended.";

fn no_chat() -> (StatusCode, String) {
    (StatusCode::NOT_FOUND, NO_CHAT.into())
}

struct Side {
    coach: bool, // the member asking is the PT
    ended: bool,
    both: [i32; 2], // the PT's and the client's ids, for tell()
}

// A number per member that goes up when something happens in one of their chats. The app asks
// /chats/wait with the number it last saw, and the answer waits until there's a newer one, so a
// message shows as it arrives. It only says "look again": what changed comes from the routes below.
// shortcut: in this process's memory, so with two copies of the API a message sent through one shows
// at the other's members within WAIT; move to a shared signal (Redis, say) when there are two
static NEWS: LazyLock<Mutex<HashMap<i32, watch::Sender<u64>>>> = LazyLock::new(Mutex::default);

fn news() -> MutexGuard<'static, HashMap<i32, watch::Sender<u64>>> {
    NEWS.lock().unwrap_or_else(PoisonError::into_inner)
}

fn tell(members: [i32; 2]) {
    let news = news();
    // One who isn't there has never asked, so has nothing to be told
    for n in members.iter().filter_map(|id| news.get(id)) {
        n.send_modify(|n| *n += 1);
    }
}

// The API is stopping: every wait is answered now, so none of them holds it up (main.rs)
pub fn tell_everyone() {
    for n in news().values() {
        n.send_modify(|n| *n += 1);
    }
}

// Under the 30 s TIME_LIMIT, and the 100 s after which Cloudflare gives up on an answer
const WAIT: Duration = Duration::from_secs(25);

// Waits have places of their own (main.rs): one lasts up to WAIT and holds no database connection, so
// they mustn't use up those of the requests that do the work. One per open app with a PT or clients
pub static WAITING: Semaphore = Semaphore::const_new(1000);
pub static WAITING_PER_CLIENT: PerClient = PerClient::new(100);

pub async fn wait_for_news(
    State(state): State<Arc<AppState>>,
    Query(q): Query<News>,
    parts: Parts,
) -> ApiResult<Json<News>> {
    let user_id = {
        // Checking who it is does use the database, so that much takes an ordinary place
        let Ok(_slot) = IN_FLIGHT.try_acquire() else {
            return Err((
                StatusCode::SERVICE_UNAVAILABLE,
                "The server is busy. Try again in a moment.".into(),
            ));
        };
        authenticate(&parts, &state).await?.0
    };
    // Starts at the time in ms, so a number from before the API restarted is never mistaken for this one
    let mut news = news()
        .entry(user_id)
        .or_insert_with(|| watch::channel(Utc::now().timestamp_millis() as u64).0)
        .subscribe();
    let _ = tokio::time::timeout(WAIT, news.wait_for(|n| *n != q.seen)).await;
    let seen = *news.borrow();
    Ok(Json(News { seen }))
}

// Every route below starts here: which end of the link this member is on. A PT only while it's
// active and the client's account open, as for the client's log (coaching.rs, as_client). The client
// also after it ended, to read what they keep. Every refusal reads the same
async fn side(db: &mut Db, user_id: i32, link: i32) -> ApiResult<Side> {
    let row = one_row(
        db,
        "SELECT c.CoachId, c.ClientId, CAST(IIF(c.CoachId = @P2, 1, 0) AS BIT) AS IsCoach,
                CAST(IIF(c.Status = 'ended', 1, 0) AS BIT) AS Ended
         FROM dbo.Coaching c JOIN dbo.Users u ON u.Id = c.ClientId
         WHERE c.Id = @P1
           AND ((c.CoachId = @P2 AND c.Status = 'active' AND u.Active = 1)
             OR (c.ClientId = @P2 AND c.Status IN ('active', 'ended')))",
        &[&link, &user_id],
    )
    .await?
    .ok_or_else(no_chat)?;
    Ok(Side {
        coach: col(&row, "IsCoach")?,
        ended: col(&row, "Ended")?,
        both: [col(&row, "CoachId")?, col(&row, "ClientId")?],
    })
}

const COLUMNS: &str = "Id, FromCoach, Body, SendId, SentAt, ReadAt, Edited";

fn to_message(r: &Row, coach: bool) -> ApiResult<Message> {
    Ok(Message {
        id: col(r, "Id")?,
        mine: col::<bool>(r, "FromCoach")? == coach,
        text: col::<&str>(r, "Body")?.to_string(),
        send_id: col::<&str>(r, "SendId")?.to_string(),
        sent_at: col::<NaiveDateTime>(r, "SentAt")?.and_utc(),
        read_at: r.get::<NaiveDateTime, _>("ReadAt").map(|t| t.and_utc()),
        edited: col(r, "Edited")?,
    })
}

// The newest messages of a chat, or with `before` the ones older than that
async fn page(db: &mut Db, link: i32, before: Option<i32>, take: usize) -> ApiResult<Vec<Row>> {
    let mut rows = all_rows(
        db,
        &format!(
            "SELECT TOP (@P3) {COLUMNS} FROM dbo.Messages
             WHERE LinkId = @P1 AND Id < @P2 ORDER BY Id DESC"
        ),
        &[&link, &before.unwrap_or(i32::MAX), &(take as i32)],
    )
    .await?;
    rows.reverse();
    Ok(rows)
}

// An open chat asks for this at each piece of news: always the whole last page, as a message can be
// read, edited or deleted after it was first sent down
pub async fn list_messages(
    AuthUser(user_id, mut db): AuthUser,
    Path(link): Path<i32>,
    Query(q): Query<ChatQuery>,
) -> ApiResult<Json<Chat>> {
    let me = side(&mut db, user_id, link).await?;
    // One more than a page, to know whether there are older ones
    let rows = page(&mut db, link, q.before, PAGE + 1).await?;
    let more = rows.len() > PAGE;
    Ok(Json(Chat {
        messages: rows
            .iter()
            .skip(usize::from(more))
            .map(|r| to_message(r, me.coach))
            .collect::<ApiResult<_>>()?,
        more,
        ended: me.ended,
    }))
}

// What a member wrote, trimmed and checked
fn worded(text: &str) -> ApiResult<&str> {
    let text = text.trim();
    if text.is_empty() || !fits(text, 2000) {
        return Err(bad_request("Write 1 to 2,000 characters."));
    }
    if !plain(text, true) {
        return Err(bad_request("The message can't contain hidden characters."));
    }
    Ok(text)
}

// 60 messages, edits and deletes at once, then one every 2 seconds: more than anyone types
async fn not_too_fast(db: &mut Db, user_id: i32) -> ApiResult<()> {
    if allow(db, &format!("chat:{user_id}"), 2, 60).await? {
        return Ok(());
    }
    Err((
        StatusCode::TOO_MANY_REQUESTS,
        "That's a lot of messages. Wait a minute, then try again.".into(),
    ))
}

pub async fn send_message(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
    Path(link): Path<i32>,
    Json(m): Json<NewMessage>,
) -> ApiResult<Json<Message>> {
    let text = worded(&m.text)?;
    if m.send_id.is_empty() || m.send_id.len() > 36 || !m.send_id.is_ascii() {
        return Err(bad_request("Bad message id."));
    }
    let me = side(&mut db, user_id, link).await?;
    not_too_fast(&mut db, user_id).await?;
    // 'active' asked again in the same statement: it may have ended since `side`
    let sent = db
        .execute(
            "INSERT INTO dbo.Messages (LinkId, FromCoach, Body, SendId)
             SELECT Id, @P2, @P3, @P4 FROM dbo.Coaching WHERE Id = @P1 AND Status = 'active'",
            &[&link, &me.coach, &text, &m.send_id],
        )
        .await
        .map(|r| r.total());
    let new = match sent {
        Ok(0) => return Err(no_chat()),
        Ok(_) => true,
        // UX_Messages_Send: a phone that never heard our answer sent it again. It's stored already
        Err(e) if duplicate(&e) => false,
        Err(e) => return Err(internal(e)),
    };
    let row = one_row(
        &mut db,
        &format!(
            "SELECT {COLUMNS} FROM dbo.Messages
             WHERE LinkId = @P1 AND FromCoach = @P2 AND SendId = @P3"
        ),
        &[&link, &me.coach, &m.send_id],
    )
    .await?
    .ok_or_else(no_chat)?;
    tell(me.both);
    if new {
        let [coach, client] = me.both;
        announce(
            state,
            link,
            col(&row, "Id")?,
            if me.coach { client } else { coach },
        );
    }
    to_message(&row, me.coach).map(Json)
}

pub async fn edit_message(
    AuthUser(user_id, mut db): AuthUser,
    Path((link, id)): Path<(i32, i32)>,
    Json(m): Json<EditMessage>,
) -> ApiResult<Json<Message>> {
    rewrite(&mut db, user_id, link, id, worded(&m.text)?).await
}

pub async fn delete_message(
    AuthUser(user_id, mut db): AuthUser,
    Path((link, id)): Path<(i32, i32)>,
) -> ApiResult<Json<Message>> {
    rewrite(&mut db, user_id, link, id, "").await
}

// A member changes a message of their own, or with '' deletes it. The old words are gone for good,
// from a later report too. When it was read stays: it says when the other one saw it, not which words
async fn rewrite(
    db: &mut Db,
    user_id: i32,
    link: i32,
    id: i32,
    text: &str,
) -> ApiResult<Json<Message>> {
    let me = side(db, user_id, link).await?;
    if me.ended {
        return Err(no_chat());
    }
    not_too_fast(db, user_id).await?;
    let row = one_row(
        db,
        "UPDATE m SET Body = @P4, Edited = 1 OUTPUT inserted.*
         FROM dbo.Messages m JOIN dbo.Coaching c ON c.Id = m.LinkId AND c.Status = 'active'
         WHERE m.LinkId = @P1 AND m.Id = @P2 AND m.FromCoach = @P3 AND m.Body <> N''",
        &[&link, &id, &me.coach, &text],
    )
    .await?
    .ok_or((
        StatusCode::NOT_FOUND,
        "That message has been deleted.".to_string(),
    ))?;
    tell(me.both);
    to_message(&row, me.coach).map(Json)
}

// The other one's messages have been on this member's screen, which they see as "Read"
pub async fn read_messages(
    AuthUser(user_id, mut db): AuthUser,
    Path(link): Path<i32>,
    Json(r): Json<ReadUpTo>,
) -> ApiResult<StatusCode> {
    let me = side(&mut db, user_id, link).await?;
    let read = db
        .execute(
            "UPDATE dbo.Messages SET ReadAt = SYSUTCDATETIME()
             WHERE LinkId = @P1 AND FromCoach = @P2 AND Id <= @P3 AND ReadAt IS NULL",
            &[&link, &!me.coach, &r.up_to],
        )
        .await
        .map_err(internal)?;
    if read.total() > 0 {
        tell(me.both);
    }
    Ok(StatusCode::NO_CONTENT)
}

// The numbers on the Clients and PT tabs, and on each client's row
pub async fn unread(AuthUser(user_id, mut db): AuthUser) -> ApiResult<Json<Vec<Unread>>> {
    unread_of(&mut db, user_id).await.map(Json)
}

pub async fn unread_of(db: &mut Db, user_id: i32) -> ApiResult<Vec<Unread>> {
    let rows = all_rows(
        db,
        "SELECT c.Id, CAST(IIF(c.CoachId = @P1, 1, 0) AS BIT) AS IsCoach, COUNT(*) AS N
         FROM dbo.Coaching c
         JOIN dbo.Users u ON u.Id = c.ClientId
         JOIN dbo.Messages m ON m.LinkId = c.Id AND m.ReadAt IS NULL AND m.Body <> N''
         WHERE (c.CoachId = @P1 AND c.Status = 'active' AND u.Active = 1 AND m.FromCoach = 0)
            OR (c.ClientId = @P1 AND m.FromCoach = 1)
         GROUP BY c.Id, c.CoachId",
        &[&user_id],
    )
    .await?;
    rows.iter()
        .map(|r| {
            Ok(Unread {
                id: col(r, "Id")?,
                coach: col(r, "IsCoach")?,
                count: col(r, "N")?,
            })
        })
        .collect()
}

// The client clears a chat they kept. Only once the coaching has ended: until then it's the PT's too
pub async fn delete_chat(
    AuthUser(user_id, mut db): AuthUser,
    Path(link): Path<i32>,
) -> ApiResult<StatusCode> {
    change_own(
        &mut db,
        "DELETE m FROM dbo.Messages m JOIN dbo.Coaching c ON c.Id = m.LinkId
         WHERE c.Id = @P1 AND c.ClientId = @P2 AND c.Status = 'ended'",
        &[&link, &user_id],
        NO_CHAT,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// Emails the last page of a chat to support, who otherwise can't see any of it. The other one isn't told
pub async fn report_chat(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
    Path(link): Path<i32>,
    Json(r): Json<Report>,
) -> ApiResult<StatusCode> {
    let why = r.why.trim();
    if !fits(why, 1000) || !plain(why, true) {
        return Err(bad_request(
            "Write up to 1,000 characters, none of them hidden.",
        ));
    }
    let me = side(&mut db, user_id, link).await?;
    // As for messages to support, and out of the same allowance for everyone (send_support)
    if !(allow(&mut db, &format!("report:{user_id}"), 3600, 3).await?
        && allow(&mut db, "support", 30 * 60, 20).await?)
    {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "You've sent a few already. Try again in an hour.".into(),
        ));
    }
    let ends = one_row(
        &mut db,
        "SELECT CoachId, ClientId FROM dbo.Coaching WHERE Id = @P1",
        &[&link],
    )
    .await?
    .ok_or_else(no_chat)?;
    let (coach_id, client_id) = (col(&ends, "CoachId")?, col(&ends, "ClientId")?);
    let mut who = Vec::new();
    for (role, id) in [("PT", coach_id), ("Client", client_id)] {
        let row = member_row(&mut db, id).await?;
        let email = col::<&str>(&row, "Email")?.to_string();
        who.push((role, id, name_of(&row, &email), email));
    }
    let (coach, client) = (&who[0], &who[1]);
    let by = if me.coach { coach } else { client };
    let chat = page(&mut db, link, None, PAGE)
        .await?
        .iter()
        .map(|r| {
            let from = if col(r, "FromCoach")? { coach } else { client };
            // Set in, so a message can't be written to look like the next one in the list
            let (text, edited): (&str, bool) = (col(r, "Body")?, col(r, "Edited")?);
            let state = match (text.is_empty(), edited) {
                (true, _) => " (deleted)",
                (false, true) => " (edited)",
                (false, false) => "",
            };
            Ok(format!(
                "{} UTC, {}{state}:\n    {}",
                col::<NaiveDateTime>(r, "SentAt")?.format("%-d %b %Y %H:%M"),
                from.2,
                text.replace('\n', "\n    ")
            ))
        })
        .collect::<ApiResult<Vec<_>>>()?
        .join("\n\n");
    let people = who
        .iter()
        .map(|(role, id, name, email)| format!("{role}: {name} <{email}> (member {id})"))
        .collect::<Vec<_>>()
        .join("\n");
    let body = format!(
        "{} reported a chat (link {link}).\n\n{people}\n\nWhat's wrong: {}\n\nThe last {PAGE} messages:\n\n{chat}\n\nReply to this email to answer {}. The other person hasn't been told.",
        by.2,
        if why.is_empty() {
            "they didn't say"
        } else {
            why
        },
        by.2,
    );
    // Waited for, as in send_support: if it doesn't go, the member is told
    send_mail_reply_to(
        &state,
        &state.support_mail_to,
        by.3.parse().ok(),
        format!("Repnetic report: {}", by.2),
        body,
    )
    .await
    .map_err(|e| internal(format!("mail error: {e}")))?;
    Ok(StatusCode::NO_CONTENT)
}
