use std::{
    collections::BTreeMap,
    net::{IpAddr, SocketAddr},
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

use axum::{
    Json,
    extract::{ConnectInfo, FromRequestParts, Request, State},
    http::{Extensions, HeaderMap, StatusCode, header::USER_AGENT, request::Parts},
    middleware::Next,
    response::{IntoResponse, Response},
};
use chrono::{DateTime, NaiveDateTime, Utc};
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor, message::Mailbox};
use ring::aead::LessSafeKey;
use tiberius::{Client, Config, Row, ToSql};
use tokio::{net::TcpStream, sync::Semaphore};
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use crate::captcha::Turnstile;
use crate::models::ClientError;
use crate::social::{Apple, Provider};
use crate::tokens::make_verify_token;

pub struct AppState {
    pub db_config: Config,
    pub jwt_secret: String,
    // Seals 2FA secrets in the database (passwords::seal_secret)
    pub totp_key: LessSafeKey,
    pub frontend_url: String,
    pub mailer: AsyncSmtpTransport<Tokio1Executor>,
    pub mail_from: Mailbox,
    // Where crash reports from members' apps are emailed (ERROR_MAIL_TO); None = only logged
    pub error_mail_to: Option<String>,
    // Where members' messages from Account > Help go (SUPPORT_MAIL_TO; MAIL_FROM's address if unset)
    pub support_mail_to: String,
    pub http: reqwest::Client,
    pub stripe_key: String,
    // https://api.stripe.com/v1; a fake Stripe in the API tests
    pub stripe_url: String,
    pub stripe_price_id: String,
    // Plus paid once a year; None = only monthly is offered
    pub stripe_yearly_price_id: Option<String>,
    pub stripe_webhook_secret: String,
    // Open Food Facts asks every app to name itself: "AppName/Version (ContactEmail)"
    pub food_user_agent: String,
    // Sign in with Google or Apple; None until .env sets it up, and then it's refused
    pub google: Option<Provider>,
    pub apple: Option<Apple>,
    // The captcha on sign-up and forgot password; None until .env sets it up, and then it isn't checked
    pub turnstile: Option<Turnstile>,
}

// True while `bucket` has tries left: up to `burst` at once, then one more every `every_secs`.
// In the database, not memory, so every API process counts together.
// Tat is when the bucket has every try back (GCRA); a try fits while Tat is under burst - 1 steps
// ahead, and moves it one step on. HOLDLOCK makes two racing tries take turns
pub async fn allow(db: &mut Db, bucket: &str, every_secs: i32, burst: i32) -> ApiResult<bool> {
    let spent = one_row(
        db,
        "DECLARE @now DATETIME2 = SYSUTCDATETIME();
         MERGE dbo.RateLimits WITH (HOLDLOCK) AS r
         USING (SELECT @P1 AS Bucket) AS s ON r.Bucket = s.Bucket
         WHEN MATCHED AND r.Tat <= DATEADD(SECOND, @P2 * (@P3 - 1), @now) THEN
             UPDATE SET Tat = DATEADD(SECOND, @P2, IIF(r.Tat > @now, r.Tat, @now))
         WHEN NOT MATCHED THEN
             INSERT (Bucket, Tat) VALUES (@P1, DATEADD(SECOND, @P2, @now))
         OUTPUT 1;",
        &[&bucket, &every_secs, &burst],
    )
    .await?;
    Ok(spent.is_some())
}

// One new attempt every 2 seconds per client IP, bursts of up to 30:
// room for a gym's members logging in over one shared Wi-Fi
pub async fn ip_limit(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut req: Request,
    next: Next,
) -> ApiResult<Response> {
    let ip = client_ip(peer.ip(), req.headers());
    let mut db = connect(&state).await.map_err(internal)?;
    if !allow(&mut db, &format!("ip:{ip}"), 2, 30).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Too many tries. Wait a moment and try again.".into(),
        ));
    }
    // Handed on to the route (Conn, authenticate), so it doesn't open a second one
    req.extensions_mut()
        .insert(Opened(Arc::new(Mutex::new(Some(db)))));
    Ok(next.run(req).await)
}

// A connection a middleware already opened, for the route to take (take_or_connect)
#[derive(Clone)]
pub struct Opened(Arc<Mutex<Option<Db>>>);

// The connection ip_limit opened for this request, or a new one on routes without it
pub async fn take_or_connect(state: &AppState, ext: &Extensions) -> ApiResult<Db> {
    match take_opened(ext) {
        Some(db) => Ok(db),
        None => connect(state).await.map_err(internal),
    }
}

// The connection a middleware opened, the first time it's asked for; None after that
fn take_opened(ext: &Extensions) -> Option<Db> {
    ext.get::<Opened>()
        .and_then(|o| o.0.lock().unwrap_or_else(PoisonError::into_inner).take())
}

// A route's database connection, untagged: for routes that check no token (login, sign-up)
pub struct Conn(pub Db);

impl FromRequestParts<Arc<AppState>> for Conn {
    type Rejection = (StatusCode, String);

    async fn from_request_parts(
        parts: &mut Parts,
        state: &Arc<AppState>,
    ) -> Result<Self, Self::Rejection> {
        Ok(Conn(take_or_connect(state, &parts.extensions).await?))
    }
}

// Requests the API works on at once. Each holds a database connection and may wait for an Argon2 slot,
// so past this it answers 503 straight away instead of queueing until SQL Server runs out of
// connections. The app's outbox keeps a workout through a 503 like any server error
pub static IN_FLIGHT: Semaphore = Semaphore::const_new(100);

// The longest a request may hold its slot. Without it, a client sending its body a byte at a time
// would keep the slot as long as it liked, and 100 of them would turn every member away.
// A transaction cut off here is undone, because its connection closes. 503, so the outbox tries again
pub const TIME_LIMIT: Duration = Duration::from_secs(30);

// Requests one client (an IP, as the rate limits see it) may have in flight at once. Without it one
// client could hold every IN_FLIGHT slot (a member's script, or slow uploads) and turn everyone away.
// In memory, as IN_FLIGHT is: it counts this process's requests
pub struct PerClient {
    max: u32,
    open: Mutex<BTreeMap<IpAddr, u32>>,
}

// 20 is plenty for a whole gym on one Wi-Fi: a request takes milliseconds
pub static PER_CLIENT: PerClient = PerClient::new(20);

impl PerClient {
    pub const fn new(max: u32) -> PerClient {
        PerClient {
            max,
            open: Mutex::new(BTreeMap::new()),
        }
    }

    // One of the client's places, or None when it has them all
    fn take(&'static self, ip: IpAddr) -> Option<Place> {
        let mut open = self.open.lock().unwrap_or_else(PoisonError::into_inner);
        let n = open.entry(ip).or_insert(0);
        if *n >= self.max {
            return None;
        }
        *n += 1;
        Some(Place(self, ip))
    }
}

// A client's place, given back when its request ends, however it ends
struct Place(&'static PerClient, IpAddr);

impl Drop for Place {
    fn drop(&mut self) {
        let mut open = self.0.open.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(n) = open.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                open.remove(&self.1);
            }
        }
    }
}

pub async fn busy_limit(
    State((slots, clients, limit)): State<(&'static Semaphore, &'static PerClient, Duration)>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    let busy = || {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            "The server is busy. Try again in a moment.",
        )
            .into_response()
    };
    // The client's own cap first, so a client at it never takes one of everyone's slots
    let Some(_place) = clients.take(client_ip(peer.ip(), req.headers())) else {
        return busy();
    };
    let Ok(_slot) = slots.try_acquire() else {
        return busy();
    };
    tokio::time::timeout(limit, next.run(req))
        .await
        .unwrap_or_else(|_| {
            (
                StatusCode::SERVICE_UNAVAILABLE,
                "That took too long. Try again in a moment.",
            )
                .into_response()
        })
}

// The API only listens on 127.0.0.1 behind a proxy (Vite or Caddy), so the client IP is the last
// X-Forwarded-For entry that isn't this machine. Earlier entries come from the client and can be faked.
// Loopback entries are skipped: behind a local tunnel (cloudflared -> Vite) Vite adds 127.0.0.1,
// and the real visitor is the entry Cloudflare added just before it.
// The client's IP as the rate limits see it
pub fn client_ip(peer: IpAddr, headers: &HeaderMap) -> IpAddr {
    // Only our proxy (on this machine) may tell us the client's IP
    let ip = if peer.is_loopback() {
        headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| {
                s.rsplit(',')
                    .filter_map(|ip| ip.trim().parse::<IpAddr>().ok())
                    // ::ffff:127.0.0.1 is loopback too
                    .map(|ip| ip.to_canonical())
                    .find(|ip| !ip.is_loopback())
            })
            .unwrap_or(peer)
    } else {
        peer
    };
    // One IPv6 customer usually gets a whole /64, so treat it as one client
    match ip {
        IpAddr::V6(v6) => {
            let s = v6.segments();
            IpAddr::V6(std::net::Ipv6Addr::new(s[0], s[1], s[2], s[3], 0, 0, 0, 0))
        }
        v4 => v4,
    }
}

pub type Db = Client<Compat<TcpStream>>;

// The gym's time zone, as SQL Server names it: the admin and progress charts count the gym's days, not UTC's
pub const GYM_TZ: &str = "AUS Eastern Standard Time";

pub type ApiResult<T> = Result<T, (StatusCode, String)>;

// shortcut: one new connection per request, because RLS tags each connection read-only;
// move to a pool that resets connections (sp_reset_connection) if requests get slow under load
pub async fn connect(state: &AppState) -> Result<Db, tiberius::error::Error> {
    // Fail after 5 s instead of waiting out the OS timeout when the database host doesn't answer
    let tcp = tokio::time::timeout(
        Duration::from_secs(5),
        TcpStream::connect(state.db_config.get_addr()),
    )
    .await
    .map_err(|_| std::io::Error::from(std::io::ErrorKind::TimedOut))??;
    tcp.set_nodelay(true)?;
    Client::connect(state.db_config.clone(), tcp.compat_write()).await
}

// A connection for the database tests, set up from gym-api/.env as the API's own is
#[cfg(test)]
pub async fn test_db() -> Db {
    let _ = dotenvy::dotenv();
    let config = crate::db_config();
    let tcp = TcpStream::connect(config.get_addr()).await.unwrap();
    Client::connect(config, tcp.compat_write()).await.unwrap()
}

// Tags the connection as member @P1, so row-level security knows whose rows it may see. read_only: a
// connection takes one tag for good, and a second one is an error
pub const TAG: &str = "EXEC sp_set_session_context @key = N'UserId', @value = @P1, @read_only = 1";

// For a connection that didn't come from authenticate(), which tags a member's own
pub async fn set_user(db: &mut Db, user_id: i32) -> Result<(), tiberius::error::Error> {
    db.execute(TAG, &[&user_id]).await?;
    Ok(())
}

// One row per login, failed login, logged or deleted workout or admin action; kind is 'login',
// 'login_failed', 'workout', 'workout_deleted', or for admin actions 'admin_changed' / 'reset_link' / 'reactivated' (stored against the admin's id)
// and 'admin_removed' (stored against the member who lost admin access); 'deactivated' when a member
// deactivates their own account
pub async fn record(db: &mut Db, user_id: i32, kind: &str) -> ApiResult<()> {
    db.execute(
        "INSERT INTO dbo.Events (UserId, Kind) VALUES (@P1, @P2)",
        &[&user_id, &kind],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

// The previous sign-in, and how many wrong passwords were tried since then
pub async fn last_visit(db: &mut Db, id: i32) -> ApiResult<(Option<DateTime<Utc>>, i32)> {
    let row = one_row(
        db,
        "SELECT l.LastLogin,
                (SELECT COUNT(*) FROM dbo.Events
                 WHERE UserId = @P1 AND Kind = 'login_failed'
                   AND At > ISNULL(l.LastLogin, '19000101')) AS FailedSince
         FROM (SELECT MAX(At) AS LastLogin FROM dbo.Events
               WHERE UserId = @P1 AND Kind = 'login') l",
        &[&id],
    )
    .await?;
    Ok(match row {
        Some(r) => (
            r.get::<NaiveDateTime, _>("LastLogin").map(|t| t.and_utc()),
            r.get("FailedSince").unwrap_or(0),
        ),
        None => (None, 0),
    })
}

// Runs a query and returns its first row, if there is one
pub async fn one_row(db: &mut Db, sql: &str, params: &[&dyn ToSql]) -> ApiResult<Option<Row>> {
    db.query(sql, params)
        .await
        .map_err(internal)?
        .into_row()
        .await
        .map_err(internal)
}

// Runs a query that returns one number, such as SELECT COUNT(*); 0 when it returns no row
pub async fn count_rows(db: &mut Db, sql: &str, params: &[&dyn ToSql]) -> ApiResult<i32> {
    Ok(one_row(db, sql, params)
        .await?
        .and_then(|r| r.get(0))
        .unwrap_or(0))
}

// Runs an INSERT ... OUTPUT INSERTED.Id and returns the new row's id
pub async fn insert_id(db: &mut Db, sql: &str, params: &[&dyn ToSql]) -> ApiResult<i32> {
    one_row(db, sql, params)
        .await?
        .and_then(|r| r.get(0))
        .ok_or_else(|| internal("insert returned no Id"))
}

// Runs an UPDATE or DELETE on one of the member's own rows; 404 with `missing` when it matched none
pub async fn change_own(
    db: &mut Db,
    sql: &str,
    params: &[&dyn ToSql],
    missing: &str,
) -> ApiResult<()> {
    if db.execute(sql, params).await.map_err(internal)?.total() == 0 {
        return Err((StatusCode::NOT_FOUND, missing.into()));
    }
    Ok(())
}

// Runs a query and returns every row
pub async fn all_rows(db: &mut Db, sql: &str, params: &[&dyn ToSql]) -> ApiResult<Vec<Row>> {
    db.query(sql, params)
        .await
        .map_err(internal)?
        .into_first_result()
        .await
        .map_err(internal)
}

// BEGIN TRANSACTION and COMMIT go as a plain batch: execute() wraps them in sp_executesql,
// and SQL Server refuses a transaction that starts or ends inside that (error 266)
pub async fn batch(db: &mut Db, sql: &str) -> ApiResult<()> {
    db.simple_query(sql)
        .await
        .map_err(internal)?
        .into_results()
        .await
        .map_err(internal)?;
    Ok(())
}

// A column that must be there; NULL or the wrong type is a server bug, so it logs and answers 500
pub fn col<'a, T: tiberius::FromSql<'a>>(row: &'a Row, name: &str) -> ApiResult<T> {
    // try_get, as get panics on the wrong type
    row.try_get(name)
        .map_err(internal)?
        .ok_or_else(|| internal(format!("missing {name}")))
}

// A 400 whose message tells the member what to fix. Takes a check's &str or String, so
// `.map_err(bad_request)` works on either
pub fn bad_request(msg: impl Into<String>) -> (StatusCode, String) {
    (StatusCode::BAD_REQUEST, msg.into())
}

// Log the real error on the server, send a vague one to the client
pub fn internal<E: std::fmt::Display>(e: E) -> (StatusCode, String) {
    eprintln!("error: {e}");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        "server error".to_string(),
    )
}

// A member's app crashed or hit an uncaught error (POST /client-errors): written to the log, so errors
// reach us without anyone having to report them. Nothing in it names the member. Each part is cut
// short and printed with {:?}, so a report can't flood the log or forge a line in it
pub async fn client_error(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    headers: HeaderMap,
    Json(e): Json<ClientError>,
) -> StatusCode {
    let cut = |s: &str, n: usize| s.chars().take(n).collect::<String>();
    let ua = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    let (kind, message, stack, ua) = (
        cut(&e.kind, 20),
        cut(&e.message, 500),
        cut(&e.stack, 2000),
        cut(ua, 200),
    );
    eprintln!("client error: {kind:?} {message:?} stack={stack:?} ua={ua:?}");
    // Emailed too, but sparingly: the API mails through Gmail, whose daily cap also has to carry
    // members' password resets. Each error once a day, and 20 at once at most, then one an hour.
    // The log above still gets every report
    if let Some(to) = &state.error_mail_to
        && allow(
            &mut db,
            &format!("error-mail:{}", cut(&message, 200)),
            86_400,
            1,
        )
        .await
        .unwrap_or(false)
        && allow(&mut db, "error-mail", 3_600, 20)
            .await
            .unwrap_or(false)
    {
        let body = format!(
            "A member's app reported an error.\n\nKind: {kind}\nMessage: {message}\nPhone or browser: {ua}\n\nWhere in the code:\n{stack}\n\nThe same error isn't emailed again for a day; the API log has every report."
        );
        send_mail(state.clone(), to.clone(), "Repnetic app error", body);
    }
    StatusCode::NO_CONTENT
}

// Sends in the background: the response must not wait, or its timing would reveal who has an account
pub fn send_mail(state: Arc<AppState>, to: String, subject: &'static str, body: String) {
    tokio::spawn(async move {
        if let Err(e) = send_mail_reply_to(&state, &to, None, subject.into(), body).await {
            eprintln!("mail error: {e}");
        }
    });
}

// Sends now and waits for the mail server to take it, with answers going to `reply_to`: the member
// who wrote to support. The error leaves out the address: the server log is no place for members' emails
pub async fn send_mail_reply_to(
    state: &AppState,
    to: &str,
    reply_to: Option<Mailbox>,
    subject: String,
    body: String,
) -> Result<(), String> {
    let to = to.parse().map_err(|_| "not a valid address")?;
    let mut msg = Message::builder().from(state.mail_from.clone()).to(to);
    if let Some(reply_to) = reply_to {
        msg = msg.reply_to(reply_to);
    }
    let msg = msg.subject(subject).body(body).map_err(|e| e.to_string())?;
    state.mailer.send(msg).await.map_err(|e| e.to_string())?;
    Ok(())
}

// False once an address has had its share of one kind of mail that anyone can trigger, asked for from
// `ip`: 3, then one more every 20 minutes, so the app can't be used to flood an inbox. Counted per
// address and IP: per address alone, a stranger asking once every 20 minutes would use up the share
// and the member's own "Forgot password?" would never send a link. "forgot" is counted apart from
// "mail" (sign-up), because forgot_password spends it for any address typed, and that mustn't hold up
// the sign-up email of whoever registers the address later.
// Then per IP and for everyone together, or signing up made-up addresses would spend the mail
// provider's daily cap (Gmail's is about 500) and stop every member's reset links and security notices.
// Those notices and admin reset links don't come through here, so they keep what's left.
// shortcut: "mail-anon" is sized for Gmail; raise it when mail moves to a provider with a bigger cap
pub async fn may_mail(db: &mut Db, kind: &str, email: &str, ip: IpAddr) -> ApiResult<bool> {
    // Narrowest first, so a try one bucket turns away doesn't spend the wider ones
    Ok(
        allow(db, &format!("{kind}:{email}:{ip}"), 20 * 60, 3).await?
        // 20 from one IP, then 1 every 3 minutes
        && allow(db, &format!("mail-ip:{ip}"), 3 * 60, 20).await?
        // 100 from everyone, then 1 every 5 minutes: under 400 a day
        && allow(db, "mail-anon", 5 * 60, 100).await?,
    )
}

// Refuses a member's message to support, or a report, past its limit. `bucket`: whose, and which.
// The same Gmail sends members' password resets, so: 3 a member, then 1 an hour, and 20 from
// everyone, then 1 every 30 minutes (under 70 a day). Narrowest first, as in may_mail
pub async fn may_write_in(db: &mut Db, bucket: &str) -> ApiResult<()> {
    if !(allow(db, bucket, 3600, 3).await? && allow(db, "support", 30 * 60, 20).await?) {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "You've sent a few already. Try again in an hour.".into(),
        ));
    }
    Ok(())
}

// The same confirmation email for a new sign-up and for a login before the address is confirmed
pub async fn send_verify_mail(
    state: &Arc<AppState>,
    db: &mut Db,
    email: String,
    user_id: i32,
    ip: IpAddr,
) -> ApiResult<()> {
    if !may_mail(db, "mail", &email, ip).await? {
        return Ok(());
    }
    let token = make_verify_token(user_id, &state.jwt_secret).map_err(internal)?;
    send_mail(
        state.clone(),
        email,
        "Confirm your Repnetic email",
        format!(
            "Confirm your email to finish signing up:\n{}/#verify={token}\n\nThe link works for 24 hours.\n\nIf you didn't create this account, ignore this email.",
            state.frontend_url
        ),
    );
    Ok(())
}

// Tells the member about a security change they may not have made.
// Not capped by may_mail, or an attacker could use up the allowance first to silence it
pub fn send_security_notice(state: &Arc<AppState>, email: &str, what: &str) {
    send_mail(
        state.clone(),
        email.to_string(),
        "Your Repnetic account was changed",
        format!(
            "{what}\n\nIf this wasn't you, reset your password from the login screen and tell an admin."
        ),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bad_request_takes_a_checks_str_or_string() {
        let check = |ok: bool| if ok { Ok(()) } else { Err("Pick a meal.") };
        assert_eq!(
            check(false).map_err(bad_request),
            Err((StatusCode::BAD_REQUEST, "Pick a meal.".to_string()))
        );
        let owned: Result<(), String> = Err(format!("Up to {} routines.", 100));
        assert_eq!(
            owned.map_err(bad_request).unwrap_err().1,
            "Up to 100 routines."
        );
    }

    // An app with these slots and per-client places and a 200 ms limit: "/" answers at once,
    // "/slow" after 10 s
    async fn test_app(slots: &'static Semaphore, clients: &'static PerClient) -> String {
        let app = axum::Router::new()
            .route("/", axum::routing::get(|| async { "ok" }))
            .route(
                "/slow",
                axum::routing::get(|| async {
                    tokio::time::sleep(Duration::from_secs(10)).await;
                    "late"
                }),
            )
            .layer(axum::middleware::from_fn_with_state(
                (slots, clients, Duration::from_millis(200)),
                busy_limit,
            ));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await
            .unwrap()
        });
        url
    }

    async fn status(url: String) -> u16 {
        reqwest::get(url).await.unwrap().status().as_u16()
    }

    // As our proxy sends it on: the client's IP in X-Forwarded-For
    async fn status_from(url: &str, ip: &str) -> u16 {
        reqwest::Client::new()
            .get(url)
            .header("x-forwarded-for", ip)
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }

    #[tokio::test]
    async fn one_client_at_its_cap_is_turned_away_and_others_are_not() {
        static SLOTS: Semaphore = Semaphore::const_new(10);
        static ONE_EACH: PerClient = PerClient::new(1);
        let url = test_app(&SLOTS, &ONE_EACH).await;
        // A request of theirs still running holds their only place
        let held = ONE_EACH.take("203.0.113.9".parse().unwrap()).unwrap();
        assert_eq!(status_from(&url, "203.0.113.9").await, 503);
        assert_eq!(
            status_from(&url, "198.51.100.7").await,
            200,
            "another client"
        );
        drop(held);
        assert_eq!(
            status_from(&url, "203.0.113.9").await,
            200,
            "their place is back once it's done"
        );
        assert!(
            ONE_EACH.open.lock().unwrap().is_empty(),
            "a client with nothing in flight takes no room"
        );
    }

    #[tokio::test]
    async fn past_the_cap_a_request_is_turned_away_at_once() {
        static ONE: Semaphore = Semaphore::const_new(1);
        static CLIENTS: PerClient = PerClient::new(20);
        let url = test_app(&ONE, &CLIENTS).await;
        // Another request holds the only slot
        let held = ONE.try_acquire().unwrap();
        assert_eq!(status(format!("{url}/")).await, 503);
        drop(held);
        assert_eq!(
            status(format!("{url}/")).await,
            200,
            "the slot is free again"
        );
    }

    #[tokio::test]
    async fn a_request_past_the_time_limit_is_cut_off_and_frees_its_slot() {
        static ONE: Semaphore = Semaphore::const_new(1);
        static CLIENTS: PerClient = PerClient::new(20);
        let url = test_app(&ONE, &CLIENTS).await;
        let started = std::time::Instant::now();
        assert_eq!(status(format!("{url}/slow")).await, 503);
        assert!(
            started.elapsed() < Duration::from_secs(5),
            "cut off at the limit"
        );
        assert_eq!(
            status(format!("{url}/")).await,
            200,
            "its slot is free again"
        );
        assert!(
            CLIENTS.open.lock().unwrap().is_empty(),
            "and its client's place"
        );
    }

    // Mail anyone can trigger: 20 from one IP, then that IP waits while others don't; and none from
    // anyone once everyone together has spent the shared allowance. In a transaction rolled back at the
    // end, so the run spends nothing (other tests waiting on "mail-anon" just wait their turn)
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn anonymous_mail_is_capped_per_ip_and_for_everyone() {
        let mut db = test_db().await;
        batch(&mut db, "BEGIN TRANSACTION").await.unwrap();
        // The whole shared allowance, whatever earlier runs spent
        db.execute(
            "DELETE FROM dbo.RateLimits WHERE Bucket = N'mail-anon'",
            &[],
        )
        .await
        .unwrap();
        let pid = std::process::id();
        let ip = |n: u32| -> IpAddr {
            format!("2001:db8:{:x}:{n}::1", pid & 0xffff)
                .parse()
                .unwrap()
        };
        let email = |n: u32| format!("cap-{pid}-{n}@test.invalid");
        for n in 0..20 {
            assert!(may_mail(&mut db, "mail", &email(n), ip(1)).await.unwrap());
        }
        assert!(
            !may_mail(&mut db, "mail", &email(20), ip(1)).await.unwrap(),
            "a 21st address from the same IP"
        );
        assert!(
            may_mail(&mut db, "mail", &email(21), ip(2)).await.unwrap(),
            "another IP"
        );
        // A day of tries ahead: past its 100 (about 8 hours' worth)
        db.execute(
            "UPDATE dbo.RateLimits SET Tat = DATEADD(DAY, 1, SYSUTCDATETIME()) WHERE Bucket = N'mail-anon'",
            &[],
        )
        .await
        .unwrap();
        assert!(
            !may_mail(&mut db, "mail", &email(22), ip(3)).await.unwrap(),
            "everyone's allowance spent"
        );
        batch(&mut db, "ROLLBACK").await.unwrap();
    }

    // The route gets the very connection ip_limit opened (a temp table made on it is still there),
    // and only once
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn the_route_takes_the_connection_the_limit_opened() {
        let mut db = test_db().await;
        batch(&mut db, "CREATE TABLE #opened (V INT)")
            .await
            .unwrap();
        let mut ext = Extensions::new();
        ext.insert(Opened(Arc::new(Mutex::new(Some(db)))));
        let mut taken = take_opened(&ext).expect("the opened one");
        let sql = "SELECT IIF(OBJECT_ID('tempdb..#opened') IS NULL, 0, 1)";
        let row = one_row(&mut taken, sql, &[]).await.unwrap().unwrap();
        assert_eq!(row.get::<i32, _>(0), Some(1), "the same session");
        assert!(take_opened(&ext).is_none(), "taken once");
        assert!(
            take_opened(&Extensions::new()).is_none(),
            "a route without the limit"
        );
    }

    // insert_id gives back the new row's id; change_own is a 404 when its WHERE matches nothing.
    // A temp table, made with batch() so it outlives one execute()
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn insert_id_and_change_own() {
        let mut db = test_db().await;
        batch(&mut db, "CREATE TABLE #t (Id INT IDENTITY(7, 1), V INT)")
            .await
            .unwrap();
        let sql = "INSERT INTO #t (V) OUTPUT INSERTED.Id VALUES (@P1)";
        assert_eq!(insert_id(&mut db, sql, &[&1]).await.unwrap(), 7);
        assert_eq!(insert_id(&mut db, sql, &[&2]).await.unwrap(), 8);
        let update = "UPDATE #t SET V = 3 WHERE Id = @P1";
        change_own(&mut db, update, &[&8], "Gone.").await.unwrap();
        assert_eq!(
            change_own(&mut db, update, &[&9], "Gone.").await,
            Err((StatusCode::NOT_FOUND, "Gone.".to_string()))
        );
    }

    #[test]
    fn client_ip_is_the_entry_our_proxy_added() {
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        let from_peer = |peer: &str, xff: Option<&str>| {
            let mut headers = HeaderMap::new();
            if let Some(v) = xff {
                headers.insert("x-forwarded-for", v.parse().unwrap());
            }
            client_ip(ip(peer), &headers)
        };
        // through our proxy on this machine
        let req = |xff| from_peer("127.0.0.1", xff);
        // the client faked the first entry; the proxy appended the real one
        assert_eq!(req(Some("6.6.6.6, 203.0.113.9")), ip("203.0.113.9"));
        assert_eq!(req(Some("203.0.113.9")), ip("203.0.113.9"));
        // behind a local tunnel the last entry is Vite's 127.0.0.1; the visitor is the one before it
        for xff in [
            "6.6.6.6, 203.0.113.9, 127.0.0.1",
            "203.0.113.9, ::ffff:127.0.0.1",
            "203.0.113.9, ::1",
        ] {
            assert_eq!(req(Some(xff)), ip("203.0.113.9"), "{xff}");
        }
        // only loopback entries: fall back to the peer
        assert_eq!(req(Some("127.0.0.1")), ip("127.0.0.1"));
        // no header (e.g. curl straight to the API on this machine): fall back to the peer
        assert_eq!(req(None), ip("127.0.0.1"));

        // the peer isn't our proxy, so its header is ignored
        assert_eq!(
            from_peer("198.51.100.7", Some("203.0.113.9")),
            ip("198.51.100.7")
        );
        // two IPv6 addresses in the same /64 share one bucket
        assert_eq!(
            from_peer("2001:db8:1:2::1", Some("")),
            from_peer("2001:db8:1:2:ffff::9", Some(""))
        );
    }

    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn a_column_of_the_wrong_type_is_an_error_not_a_crash() {
        let mut db = test_db().await;
        let row = one_row(&mut db, "SELECT CAST(1 AS BIGINT) AS N", &[])
            .await
            .unwrap()
            .unwrap();
        assert!(col::<i32>(&row, "N").is_err());
        assert_eq!(col::<i64>(&row, "N").unwrap(), 1);
    }
}
