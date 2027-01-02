// The API end to end: each test starts the real router (routes() in main.rs) on a spare port and sends
// it real HTTP requests, against a real SQL Server. CI runs them on a throwaway database
// (.github/workflows/ci.yml, api-db), connected as gym_app with row-level security on, like production.
// Locally: cargo test -- --ignored, with gym-api/.env pointing at a database you don't mind filling:
// every run adds new members (…@test.invalid), as gym_app may not delete users outside an account erase.
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::Duration,
};

use jiff::{Timestamp, ToSpan};
use lettre::{AsyncSmtpTransport, Tokio1Executor};
use reqwest::{Method, StatusCode};
use serde_json::{Value, json};

use crate::dates::{Day, Moment};
use crate::missed_mail::morning_report;
use crate::passwords::{MAX_TOTP_FAILURES, decode_secret, make_totp, open_secret, totp_key};
use crate::push::tests::{AUTH, open, phone};
use crate::social::{
    Apple, Provider, check_link_password, link_or_create, owner_of,
    tests::{EC_KEY, id_token, key_set},
};
use crate::state::{
    AppState, all_rows, batch, connect, count_rows, deliver, letter, may_mail, one_row, set_user,
};
use crate::tokens::{
    CLEAR_REFRESH, make_email_token, make_reset_token, make_self_reset_token, make_verify_token,
};
use crate::two_factor::seal_old_secrets;
use crate::workouts::EXPORTS;

// Strong enough for check_password (zxcvbn 4), and the same for every test member
const PASSWORD: &str = "correct-Horse-battery-staple-9";

static NEXT: AtomicU32 = AtomicU32::new(1);

// A number no other member made by this test run, or a run going on beside it, has
fn unique() -> String {
    format!(
        "{}-{}",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}

// A client address of each member's own. The per-IP limits on sign-up and login would otherwise be
// shared by every test on this machine, and they last beyond a run (dbo.RateLimits). The API takes it
// from X-Forwarded-For because the request comes from 127.0.0.1, as it would from its proxy; IPv6 is
// counted per /64, so the member's number goes in the first four groups
fn new_ip() -> String {
    let pid = std::process::id();
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    format!(
        "2001:{:x}:{:x}:{:x}::1",
        pid >> 16,
        pid & 0xffff,
        n & 0xffff
    )
}

// A workout's clientId: a UUID's shape, which the API checks
fn client_id() -> String {
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    format!("{:08x}-0000-4000-8000-{:012x}", std::process::id(), n)
}

fn workout(client_id: &str, exercise_id: i32) -> Value {
    json!({
        "name": "Push day",
        "date": Moment::now(),
        "clientId": client_id,
        "durationSec": 3600,
        "exercises": [{ "exerciseId": exercise_id, "sets": [{ "weightKg": 60.0, "reps": 8 }] }],
    })
}

struct Member {
    id: i32,
    email: String,
    token: String,
    ip: String,
}

struct Api {
    base: String,
    http: reqwest::Client,
    state: Arc<AppState>,
    // Every form posted to the fake Apple and Stripe: (path, form)
    apple_calls: Calls,
    // Every email the API sent, as the mail server got it: headers, a blank line, then the body
    mail: Mail,
}

type Calls = Arc<Mutex<Vec<(&'static str, HashMap<String, String>)>>>;
type Mail = Arc<Mutex<Vec<String>>>;

// A mail server on a spare port that takes every message and keeps it in `mail`. Just enough SMTP
// for lettre: every command gets 250, except DATA (354, then the message up to a lone ".") and QUIT
async fn fake_mail_server(mail: Mail) -> u16 {
    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let was_busy = Arc::new(AtomicBool::new(false));
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            let mail = mail.clone();
            let was_busy = was_busy.clone();
            tokio::spawn(async move {
                let (read, mut write) = socket.into_split();
                let mut lines = BufReader::new(read).lines();
                let _ = write.write_all(b"220 fake\r\n").await;
                while let Ok(Some(line)) = lines.next_line().await {
                    let command = line.get(..4).unwrap_or("").to_ascii_uppercase();
                    let reply: &[u8] = match command.as_str() {
                        "DATA" => {
                            let _ = write.write_all(b"354 go on\r\n").await;
                            let mut message = String::new();
                            while let Ok(Some(l)) = lines.next_line().await {
                                if l == "." {
                                    break;
                                }
                                message.push_str(&l);
                                message.push('\n');
                            }
                            // A message saying so is turned away, as a real server might
                            if message.contains("Refuse this one.") {
                                b"554 refused\r\n"
                            // And one saying so has to come back later, the first time
                            } else if message.contains("Too busy for this one.")
                                && !was_busy.swap(true, Ordering::Relaxed)
                            {
                                b"451 later\r\n"
                            } else {
                                mail.lock().unwrap().push(message);
                                b"250 kept\r\n"
                            }
                        }
                        "QUIT" => b"221 bye\r\n",
                        _ => b"250 ok\r\n",
                    };
                    let _ = write.write_all(reply).await;
                }
            });
        }
    });
    port
}

// Repnetic's ids with Google and Apple, in these tests
const GOOGLE_ID: &str = "test-google-web-id";
const APPLE_APP: &str = "com.barmetric.app";
const APPLE_WEB: &str = "com.barmetric.web";

// Apple and Google, played by a server on a spare port: the key set they sign tokens with, and
// Apple's code swap and revoke, which answer as Apple does and note what they were sent. Also
// Stripe, under /stripe: the customer update, checkout, discount codes, the Plus price, and one active Plus
// subscription for any customer
async fn fake_apple_and_google(calls: Calls) -> String {
    use axum::{
        Form, Json,
        extract::Path,
        routing::{get, post},
    };
    type Sent = Form<HashMap<String, String>>;
    let token_calls = calls.clone();
    let app = axum::Router::new()
        .route("/keys", get(|| async { Json(key_set()) }))
        .route(
            "/token",
            post(move |Form(f): Sent| async move {
                let refresh = format!("refresh-for-{}", f["code"]);
                token_calls.lock().unwrap().push(("token", f));
                Json(json!({ "refresh_token": refresh }))
            }),
        )
        .route(
            "/revoke",
            post({
                let calls = calls.clone();
                move |Form(f): Sent| async move {
                    calls.lock().unwrap().push(("revoke", f));
                }
            }),
        )
        // The Plus price's product (plus_product), and the subscriptions sync_customer reads
        .route(
            "/stripe/prices/{id}",
            get(|Path(id): Path<String>| async move {
                let (amount, every) = if id == "price_year" { (7900, "year") } else { (999, "month") };
                Json(json!({ "id": id, "product": "prod_plus", "unit_amount": amount, "currency": "aud",
                    "recurring": { "interval": every, "interval_count": 1 } }))
            }),
        )
        // Two pages: a newer ended one, then the active Plus one, which a sync that read only the
        // first page would miss
        .route(
            "/stripe/subscriptions",
            get(
                |axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>| async move {
                    let sub = |id: &str, status: &str| json!({ "id": id, "status": status, "items": { "data": [
                        { "current_period_end": 1_900_000_000, "price": { "id": "price_none", "product": "prod_plus" } }
                    ] } });
                    Json(match q.get("starting_after").map(String::as_str) {
                        None => json!({ "data": [sub("sub_new", "canceled")], "has_more": true }),
                        Some("sub_new") => json!({ "data": [sub("sub_old", "active")], "has_more": false }),
                        Some(_) => json!({ "data": [], "has_more": false }),
                    })
                },
            ),
        )
        // Discount codes (discounts.rs). TAKEN is the one code already in use; the list holds SUMMER20,
        // then on a second page the older WINTER10
        .route(
            "/stripe/promotion_codes",
            get(
                |axum::extract::Query(q): axum::extract::Query<HashMap<String, String>>| async move {
                    let summer = json!({ "id": "promo_summer", "code": "SUMMER20", "active": true,
                        "times_redeemed": 4, "max_redemptions": 50, "expires_at": 1_900_000_000,
                        "promotion": { "type": "coupon", "coupon": { "percent_off": 20.0,
                            "duration": "repeating", "duration_in_months": 3 } } });
                    match q.get("code").map(String::as_str) {
                        Some("TAKEN") => Json(json!({ "data": [summer] })),
                        Some(_) => Json(json!({ "data": [] })),
                        None if q.get("starting_after").is_some_and(|a| a == "promo_summer") => {
                            Json(json!({ "data": [{ "id": "promo_winter", "code": "WINTER10",
                                "active": false, "times_redeemed": 9, "max_redemptions": null,
                                "expires_at": null, "promotion": { "type": "coupon", "coupon": {
                                    "percent_off": 10.0, "duration": "once" } } }], "has_more": false }))
                        }
                        None => Json(json!({ "data": [summer], "has_more": true })),
                    }
                },
            )
            .post({
                let calls = calls.clone();
                move |Form(f): Sent| async move {
                    let made = json!({ "id": "promo_new", "code": f.get("code").map_or("AUTO1234", String::as_str),
                        "active": true, "times_redeemed": 0,
                        "max_redemptions": f.get("max_redemptions").map(|n| n.parse::<i64>().unwrap()),
                        "expires_at": f.get("expires_at").map(|t| t.parse::<i64>().unwrap()) });
                    calls.lock().unwrap().push(("stripe-promo", f));
                    Json(made)
                }
            }),
        )
        .route(
            "/stripe/promotion_codes/{id}",
            post({
                let calls = calls.clone();
                move |Path(id): Path<String>, Form(mut f): Sent| async move {
                    f.insert("id".into(), id);
                    calls.lock().unwrap().push(("stripe-promo-update", f));
                    Json(json!({}))
                }
            }),
        )
        .route(
            "/stripe/coupons",
            post({
                let calls = calls.clone();
                move |Form(f): Sent| async move {
                    let made = json!({ "id": "coupon_new", "percent_off": f["percent_off"].parse::<f64>().unwrap(),
                        "duration": f["duration"],
                        "duration_in_months": f.get("duration_in_months").map(|m| m.parse::<i64>().unwrap()) });
                    calls.lock().unwrap().push(("stripe-coupon", f));
                    Json(made)
                }
            }),
        )
        // A checkout: the member's customer, no payment page still open, and a new one
        .route(
            "/stripe/customers",
            post(|| async { Json(json!({ "id": "cus_new" })) }),
        )
        .route(
            "/stripe/checkout/sessions",
            get(|| async { Json(json!({ "data": [] })) }).post({
                let calls = calls.clone();
                move |Form(f): Sent| async move {
                    calls.lock().unwrap().push(("stripe-checkout", f));
                    Json(json!({ "url": "https://checkout.stripe.com/pay" }))
                }
            }),
        )
        // Stripe's customer update, as confirm_email sends it
        .route(
            "/stripe/customers/{id}",
            post(
                move |Path(id): Path<String>, Form(mut f): Sent| async move {
                    f.insert("id".into(), id);
                    calls.lock().unwrap().push(("stripe-customer", f));
                    Json(json!({}))
                },
            ),
        );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    base
}

// The API as main() serves it, on a port of its own, mailing to fake_mail_server
async fn api() -> Api {
    api_with(|_| {}).await
}

// As api(), with something in its state changed, e.g. an address nothing answers at
async fn api_with(change: impl FnOnce(&mut AppState)) -> Api {
    let _ = dotenvy::dotenv();
    let apple_calls = Calls::default();
    let fake = fake_apple_and_google(apple_calls.clone()).await;
    let mail = Mail::default();
    let mail_port = fake_mail_server(mail.clone()).await;
    let mut apple = Apple::new(
        APPLE_APP.into(),
        Some(APPLE_WEB.into()),
        "TEAM123".into(),
        "KEY123".into(),
        jsonwebtoken::EncodingKey::from_ec_pem(EC_KEY.as_bytes()).unwrap(),
    );
    apple.id.keys_url = format!("{fake}/keys");
    apple.token_url = format!("{fake}/token");
    apple.revoke_url = format!("{fake}/revoke");
    let mut state = AppState {
        db_config: crate::db_config(),
        idle: Default::default(),
        jwt_secret: "api-tests-secret-that-is-at-least-32-chars".into(),
        totp_key: totp_key("api-tests-totp-key-that-is-at-least-32-chars"),
        frontend_url: "http://localhost".into(),
        mailer: AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous("127.0.0.1")
            .port(mail_port)
            .build(),
        mail_from: "Repnetic <tests@example.com>".parse().unwrap(),
        error_mail_to: Some("errors@test.invalid".into()),
        support_mail_to: "support@test.invalid".into(),
        http: crate::state::http_client(),
        stripe_key: "sk_test_none".into(),
        stripe_url: format!("{fake}/stripe"),
        stripe_price_id: "price_none".into(),
        stripe_yearly_price_id: Some("price_year".into()),
        stripe_webhook_secret: "whsec_none".into(),
        food_user_agent: "RepneticTests/1.0".into(),
        google: Some(Provider::google(
            vec![GOOGLE_ID.into()],
            format!("{fake}/keys"),
        )),
        apple: Some(apple),
        turnstile: None,
    };
    // Every sign-up here spends the mail allowance everyone shares (may_mail), and support messages
    // theirs, which outlast a run in dbo.RateLimits: without this, runs close together on one database
    // would find them spent
    connect(&state)
        .await
        .unwrap()
        .execute(
            "DELETE FROM dbo.RateLimits WHERE Bucket IN (N'mail-anon', N'support', N'report')",
            &[],
        )
        .await
        .unwrap();
    change(&mut state);
    // Without the connection used just above: `change` may have moved the database
    state.idle = Default::default();
    let state = Arc::new(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = crate::routes(state.clone());
    tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .unwrap();
    });
    Api {
        base,
        http: reqwest::Client::new(),
        state,
        apple_calls,
        mail,
    }
}

// What Google's sign-in would hand the app for this person
fn google_token(subject: &str, email: &str, email_verified: bool) -> String {
    let claims = json!({ "email": email, "email_verified": email_verified, "given_name": "Gina", "family_name": "Google" });
    id_token("https://accounts.google.com", GOOGLE_ID, subject, claims)
}

// What Apple's sign-in would hand the iPhone app (APPLE_APP) or the website (APPLE_WEB)
fn apple_token(client_id: &str, subject: &str, email: &str) -> String {
    let claims = json!({ "email": email, "email_verified": "true" });
    id_token("https://appleid.apple.com", client_id, subject, claims)
}

impl Api {
    async fn send(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        ip: &str,
        body: Option<Value>,
    ) -> reqwest::Response {
        let mut req = self
            .http
            .request(method, format!("{}{path}", self.base))
            .header("x-forwarded-for", ip);
        if let Some(token) = token {
            req = req.bearer_auth(token);
        }
        if let Some(body) = body {
            req = req.json(&body);
        }
        req.send().await.unwrap()
    }

    // The status and the body: JSON, or the API's error text as a JSON string
    async fn call(
        &self,
        method: Method,
        path: &str,
        token: Option<&str>,
        ip: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let res = self.send(method, path, token, ip, body).await;
        let status = res.status();
        let text = res.text().await.unwrap();
        (
            status,
            serde_json::from_str(&text).unwrap_or(Value::String(text)),
        )
    }

    // A request as a signed-in member, from their own address
    async fn by(
        &self,
        m: &Member,
        method: Method,
        path: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        self.call(method, path, Some(&m.token), &m.ip, body).await
    }

    async fn login(
        &self,
        email: &str,
        password: &str,
        ip: &str,
        remember: bool,
    ) -> reqwest::Response {
        let body = json!({ "email": email, "password": password, "remember": remember });
        self.send(Method::POST, "/auth/login", None, ip, Some(body))
            .await
    }

    // Whether an email to `to` holding `text` arrives within 5 s: the API sends mail in the background
    async fn mailed(&self, to: &str, text: &str) -> bool {
        self.mailed_times(to, text, 1).await
    }

    // Whether `n` emails to `to` holding `text` have arrived within 5 s
    async fn mailed_times(&self, to: &str, text: &str, n: usize) -> bool {
        for _ in 0..100 {
            let sent = self
                .mail
                .lock()
                .unwrap()
                .iter()
                .filter(|m| {
                    m.lines().any(|l| l.starts_with("To:") && l.contains(to)) && m.contains(text)
                })
                .count();
            if sent >= n {
                return true;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        false
    }

    async fn user_id(&self, email: &str) -> Option<i32> {
        let mut db = connect(&self.state).await.unwrap();
        one_row(
            &mut db,
            "SELECT Id FROM dbo.Users WHERE Email = @P1",
            &[&email],
        )
        .await
        .unwrap()
        .and_then(|r| r.get(0))
    }

    // Signed up and confirmed, as the email's link would, but not logged in
    async fn signed_up(&self) -> (i32, String, String) {
        let ip = new_ip();
        let email = format!("member-{}@test.invalid", unique());
        let body = json!({ "firstName": "Test", "lastName": "Member", "email": email, "password": PASSWORD, "birthDate": "1990-05-17" });
        let (status, text) = self
            .call(Method::POST, "/auth/register", None, &ip, Some(body))
            .await;
        assert_eq!(status, StatusCode::OK, "{text}");
        let id = self.user_id(&email).await.expect("the new member's row");
        // So each test starts with no health profile
        connect(&self.state)
            .await
            .unwrap()
            .execute(
                "UPDATE dbo.Users SET PendingBirthDate = NULL WHERE Id = @P1",
                &[&id],
            )
            .await
            .unwrap();
        let token = make_verify_token(id, &self.state.jwt_secret).unwrap();
        let (status, text) = self
            .call(
                Method::POST,
                "/auth/verify",
                None,
                &ip,
                Some(json!({ "token": token })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{text}");
        (id, email, ip)
    }

    // A new member, signed up, confirmed and logged in
    async fn member(&self) -> Member {
        let (id, email, ip) = self.signed_up().await;
        let res = self.login(&email, PASSWORD, &ip, false).await;
        assert_eq!(res.status(), StatusCode::OK);
        let body: Value = res.json().await.unwrap();
        let token = body["accessToken"].as_str().unwrap().to_string();
        Member {
            id,
            email,
            token,
            ip,
        }
    }

    // Turns on IsAdmin or IsCoach for a member, straight in the database. flag is always a literal
    // typed in a test, never input, so building the SQL from it is fine
    async fn grant(&self, m: &Member, flag: &str) {
        let mut db = connect(&self.state).await.unwrap();
        db.execute(
            format!("UPDATE dbo.Users SET {flag} = 1 WHERE Id = @P1"),
            &[&m.id],
        )
        .await
        .unwrap();
    }

    // Moves a member to another email straight in the database, as an opened change link would
    async fn set_email(&self, id: i32, email: &str) {
        let mut db = connect(&self.state).await.unwrap();
        db.execute(
            "UPDATE dbo.Users SET Email = @P1 WHERE Id = @P2",
            &[&email, &id],
        )
        .await
        .unwrap();
    }

    // The member's SessionVersion now, which an email-change link carries
    async fn session_version(&self, id: i32) -> i32 {
        let mut db = connect(&self.state).await.unwrap();
        one_row(
            &mut db,
            "SELECT SessionVersion FROM dbo.Users WHERE Id = @P1",
            &[&id],
        )
        .await
        .unwrap()
        .and_then(|r| r.get(0))
        .unwrap()
    }

    // One of the member's own exercises, for a workout or routine to use: CI's database has no library
    async fn own_exercise(&self, m: &Member, name: &str) -> i32 {
        let body = json!({ "name": name, "primaryMuscles": ["chest"], "secondaryMuscles": [] });
        let (status, text) = self.by(m, Method::POST, "/me/exercises", Some(body)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
        let (_, list) = self.by(m, Method::GET, "/exercises", None).await;
        list.as_array()
            .unwrap()
            .iter()
            .find(|e| e["name"] == name && e["mine"] == true)
            .and_then(|e| e["id"].as_i64())
            .unwrap() as i32
    }

    // POST /auth/social: the status and the body
    async fn social(&self, ip: &str, body: Value) -> (StatusCode, Value) {
        self.call(Method::POST, "/auth/social", None, ip, Some(body))
            .await
    }

    // Signs in with Google as this person, and returns the signed-in member
    async fn google_member(&self, subject: &str, email: &str) -> Member {
        let ip = new_ip();
        let token = google_token(subject, email, true);
        let (status, body) = self
            .social(&ip, json!({ "provider": "google", "idToken": token }))
            .await;
        assert_eq!(status, StatusCode::OK, "{body}");
        Member {
            id: self.user_id(email).await.unwrap(),
            email: email.into(),
            token: body["accessToken"].as_str().unwrap().into(),
            ip,
        }
    }

    // Turns 2FA on for the member as the Account screen does, and returns its 10 recovery codes.
    // Turning it on ends every session made without a code, the member's token included
    async fn turn_on_2fa(&self, m: &Member) -> Vec<String> {
        let (status, setup) = self
            .by(
                m,
                Method::POST,
                "/auth/2fa/setup",
                Some(json!({ "password": PASSWORD })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{setup}");
        // The code the member's authenticator app would show
        let secret = decode_secret(setup["secret"].as_str().unwrap()).unwrap();
        let code = make_totp(secret, &m.email)
            .unwrap()
            .generate_current()
            .to_string();
        let (status, on) = self
            .by(
                m,
                Method::POST,
                "/auth/2fa/confirm",
                Some(json!({ "code": code })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "{on}");
        on["codes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c.as_str().unwrap().to_string())
            .collect()
    }
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_new_member_confirms_their_email_then_logs_in() {
    let api = api().await;
    let ip = new_ip();
    let email = format!("member-{}@test.invalid", unique());
    let body = json!({ "firstName": "New", "lastName": "Member", "email": email, "password": PASSWORD, "birthDate": "1990-05-17" });
    assert_eq!(
        api.call(
            Method::POST,
            "/auth/register",
            None,
            &ip,
            Some(body.clone())
        )
        .await
        .0,
        StatusCode::OK
    );
    // Signing up again with the same email answers the same, so sign-up can't reveal who's a member
    assert_eq!(
        api.call(Method::POST, "/auth/register", None, &ip, Some(body))
            .await
            .0,
        StatusCode::OK
    );
    // Before the email's link: 409, and the app says to check their email
    assert_eq!(
        api.login(&email, PASSWORD, &ip, false).await.status(),
        StatusCode::CONFLICT
    );
    let id = api.user_id(&email).await.unwrap();
    let link = make_verify_token(id, &api.state.jwt_secret).unwrap();
    let verify = json!({ "token": link });
    assert_eq!(
        api.call(Method::POST, "/auth/verify", None, &ip, Some(verify))
            .await
            .0,
        StatusCode::OK
    );
    let res = api.login(&email, PASSWORD, &ip, false).await;
    assert_eq!(res.status(), StatusCode::OK);
    let token = res.json::<Value>().await.unwrap()["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let (status, profile) = api
        .call(Method::GET, "/account", Some(&token), &ip, None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(profile["email"], email);
    assert_eq!(profile["plus"], false);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn one_member_cannot_see_or_change_anothers_workout() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Isolation press").await;
    let (status, saved) = api
        .by(
            &a,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    let path = format!("/workouts/{}", saved["id"]);

    let (_, history) = api.by(&b, Method::GET, "/workouts", None).await;
    assert_eq!(history, json!([]), "B's history must not list A's workout");
    // To B, A's workout answers as if it didn't exist
    assert_eq!(
        api.by(&b, Method::GET, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
    let squat = api.own_exercise(&b, "Isolation squat").await;
    let edit = api
        .by(&b, Method::PUT, &path, Some(workout(&client_id(), squat)))
        .await;
    assert_eq!(edit.0, StatusCode::NOT_FOUND);
    assert_eq!(
        api.by(&b, Method::DELETE, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
    // Nor can B log a set of A's own exercise: its name would leak
    let (status, _) = api
        .by(
            &b,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // And A's workout is untouched
    let (status, detail) = api.by(&a, Method::GET, &path, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(detail["exercises"][0]["name"], "Isolation press");
}

// An exercise's note comes back with the workout; a blank one is stored as none
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn exercise_notes_are_saved() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Noted press").await;
    let mut body = workout(&client_id(), press);
    body["exercises"][0]["notes"] = json!("seat on 4");
    let (status, saved) = api
        .by(&a, Method::POST, "/workouts", Some(body.clone()))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    let path = format!("/workouts/{}", saved["id"]);
    let (_, detail) = api.by(&a, Method::GET, &path, None).await;
    assert_eq!(detail["exercises"][0]["notes"], "seat on 4");

    body["exercises"][0]["notes"] = json!("");
    let (status, _) = api.by(&a, Method::PUT, &path, Some(body)).await;
    assert_eq!(status, StatusCode::OK);
    let (_, detail) = api.by(&a, Method::GET, &path, None).await;
    assert_eq!(detail["exercises"][0]["notes"], Value::Null);
}

// Plus members read a shared exercise's steps in order. The list says which have any, to everyone;
// a member's own never do
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn plus_members_read_how_to_do_a_shared_exercise() {
    let api = api().await;
    let (plus, free) = (api.member().await, api.member().await);
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
        &[&plus.id],
    )
    .await
    .unwrap();
    // CI's database has no library, so two of its own: one with steps, one without
    let mut shared = Vec::new();
    for steps in [Some("Lie down.\nPress it up. Tip: go slowly."), None] {
        let row = one_row(
            &mut db,
            "INSERT INTO dbo.Exercises (Name, Instructions) OUTPUT INSERTED.Id VALUES (@P1, @P2)",
            &[&format!("Steps {}", client_id()), &steps],
        )
        .await
        .unwrap();
        shared.push(row.and_then(|r| r.get::<i32, _>(0)).unwrap());
    }
    let own = api.own_exercise(&plus, "Own press").await;
    // The app never gives one steps; if one had some, they'd still not be read here
    db.execute(
        "UPDATE dbo.Exercises SET Instructions = 'Private.' WHERE Id = @P1",
        &[&own],
    )
    .await
    .unwrap();
    let path = |id: i32| format!("/exercises/{id}/how-to");

    let (status, body) = api.by(&plus, Method::GET, &path(shared[0]), None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(
        body,
        json!({ "steps": ["Lie down.", "Press it up. Tip: go slowly."] })
    );
    let (status, _) = api.by(&free, Method::GET, &path(shared[0]), None).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "it's a Plus feature");
    for id in [shared[1], own] {
        let (status, _) = api.by(&plus, Method::GET, &path(id), None).await;
        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    let (_, list) = api.by(&free, Method::GET, "/exercises", None).await;
    let how_to = |id: i32| {
        let list = list.as_array().unwrap();
        list.iter().find(|e| e["id"] == id).unwrap()["howTo"].clone()
    };
    assert_eq!([how_to(shared[0]), how_to(shared[1])], [true, false]);
    // Not left for the other tests to come across
    db.execute(
        "DELETE FROM dbo.Exercises WHERE Id IN (@P1, @P2)",
        &[&shared[0], &shared[1]],
    )
    .await
    .unwrap();
}

// The exercise picker's Recent list: newest first, each exercise once, and only the member's own
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn recent_exercises_are_the_members_own_newest_first_each_once() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Recent press").await;
    let squat = api.own_exercise(&a, "Recent squat").await;
    for id in [press, squat, press] {
        let body = workout(&client_id(), id);
        let (status, saved) = api.by(&a, Method::POST, "/workouts", Some(body)).await;
        assert_eq!(status, StatusCode::CREATED, "{saved}");
    }
    let (status, recent) = api.by(&a, Method::GET, "/me/exercises/recent", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(recent, json!([press, squat]));
    let (_, theirs) = api.by(&b, Method::GET, "/me/exercises/recent", None).await;
    assert_eq!(theirs, json!([]), "B must not see A's exercises");
}

// A weighted pull-up: the body weight is saved with the set, and the one-rep max counts it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn body_weight_counts_in_the_one_rep_max() {
    let api = api().await;
    let a = api.member().await;
    let pull_up = api.own_exercise(&a, "Weighted pull-up").await;
    let mut body = workout(&client_id(), pull_up);
    body["exercises"][0]["sets"] = json!([{ "weightKg": 20.0, "reps": 6, "bodyWeightKg": 80.0 }]);
    let (status, saved) = api.by(&a, Method::POST, "/workouts", Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    let (_, detail) = api
        .by(&a, Method::GET, &format!("/workouts/{}", saved["id"]), None)
        .await;
    assert_eq!(detail["exercises"][0]["sets"][0]["bodyWeightKg"], 80.0);
    let (_, best) = api
        .by(&a, Method::GET, &format!("/exercises/{pull_up}/best"), None)
        .await;
    // (80 + 20) × (1 + 6 / 30)
    assert!(
        (best["e1rmKg"].as_f64().unwrap() - 120.0).abs() < 1e-9,
        "{best}"
    );
    assert_eq!(best["bodyweightReps"], Value::Null, "the set had a load");
}

// A workout's exercises and sets go in with one statement each: they must come back in the order
// sent, every field kept, and the same exercise done twice counts its second time as "last time"
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_whole_workout_saves_in_order_with_every_field() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Order press").await;
    let curl = api.own_exercise(&a, "Order curl").await;
    let mut body = workout(&client_id(), press);
    body["exercises"] = json!([
        { "exerciseId": press, "supersetWithNext": true, "notes": "Elbows in", "sets": [
            { "weightKg": 40.0, "reps": 10, "type": "warmup" },
            { "weightKg": 62.5, "reps": 8, "rir": 2 },
            { "weightKg": 62.5, "reps": 6, "rir": 0, "type": "failure" }
        ] },
        { "exerciseId": curl, "sets": [
            { "weightKg": 12.0, "reps": 12, "side": "L" },
            { "weightKg": 12.0, "reps": 11, "side": "R", "bodyWeightKg": 81.5 }
        ] },
        { "exerciseId": press, "notes": "", "sets": [{ "weightKg": 50.0, "reps": 15, "type": "drop" }] }
    ]);
    let (status, saved) = api.by(&a, Method::POST, "/workouts", Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    assert_eq!(saved["sets"], 6);
    let (_, detail) = api
        .by(&a, Method::GET, &format!("/workouts/{}", saved["id"]), None)
        .await;
    let ex = &detail["exercises"];
    assert_eq!(ex[0]["exerciseId"], press, "{detail}");
    assert_eq!(ex[0]["supersetWithNext"], true);
    assert_eq!(ex[0]["notes"], "Elbows in");
    let reps: Vec<_> = ex[0]["sets"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["reps"].clone())
        .collect();
    assert_eq!(reps, [json!(10), json!(8), json!(6)]);
    assert_eq!(ex[0]["sets"][0]["type"], "warmup");
    assert_eq!(ex[0]["sets"][1]["weightKg"], 62.5);
    assert_eq!(ex[0]["sets"][2]["rir"], 0);
    assert_eq!(ex[1]["exerciseId"], curl);
    assert_eq!(ex[1]["supersetWithNext"], false);
    assert_eq!(ex[1]["notes"], Value::Null);
    assert_eq!(ex[1]["sets"][0]["side"], "L");
    assert_eq!(ex[1]["sets"][1]["side"], "R");
    assert_eq!(ex[1]["sets"][1]["bodyWeightKg"], 81.5);
    assert_eq!(ex[2]["notes"], Value::Null, "\"\" is none");
    let (_, last) = api
        .by(&a, Method::GET, &format!("/exercises/{press}/last"), None)
        .await;
    assert_eq!(
        last,
        json!([{ "weightKg": 50.0, "reps": 15, "rir": null, "side": null,
                              "type": "drop", "bodyWeightKg": null }]),
        "its second time"
    );
}

// Members finishing workouts at the same moment: each save puts many rows in at once, which must
// not make SQL Server scan dbo.Workouts and deadlock one save against another (500s)
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn workouts_saved_at_the_same_moment_all_go_in() {
    let api = api().await;
    let mut members = Vec::new();
    for n in 0..4 {
        let m = api.member().await;
        let ids = [
            api.own_exercise(&m, &format!("Same moment A{n}")).await,
            api.own_exercise(&m, &format!("Same moment B{n}")).await,
        ];
        members.push((m, ids));
    }
    let big = |ids: [i32; 2]| {
        let mut body = workout(&client_id(), ids[0]);
        let sets: Vec<_> = (0..5)
            .map(|r| json!({ "weightKg": 50.0, "reps": 5 + r }))
            .collect();
        body["exercises"] = json!([
            { "exerciseId": ids[0], "sets": sets }, { "exerciseId": ids[1], "sets": sets },
            { "exerciseId": ids[0], "sets": sets }, { "exerciseId": ids[1], "sets": sets }
        ]);
        body
    };
    let save = |n: usize| {
        let (m, ids) = &members[n];
        api.by(m, Method::POST, "/workouts", Some(big(*ids)))
    };
    for _ in 0..5 {
        let answers = tokio::join!(save(0), save(1), save(2), save(3));
        for (status, text) in [answers.0, answers.1, answers.2, answers.3] {
            assert_eq!(status, StatusCode::CREATED, "{text}");
        }
    }
}

// /best carries last time's sets too, the same as /last, so adding an exercise is one request.
// Free members get them as well; never done = none
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn best_brings_last_times_sets() {
    let api = api().await;
    let a = api.member().await;
    let row = api.own_exercise(&a, "Best row").await;
    let best = format!("/exercises/{row}/best");
    let (_, before) = api.by(&a, Method::GET, &best, None).await;
    assert_eq!(before["previous"], json!([]), "{before}");
    let mut body = workout(&client_id(), row);
    body["exercises"][0]["sets"] = json!([
        { "weightKg": 50.0, "reps": 10, "type": "warmup" },
        { "weightKg": 70.0, "reps": 8, "rir": 2 }
    ]);
    let (status, saved) = api.by(&a, Method::POST, "/workouts", Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    let (status, after) = api.by(&a, Method::GET, &best, None).await;
    assert_eq!(status, StatusCode::OK);
    let (_, last) = api
        .by(&a, Method::GET, &format!("/exercises/{row}/last"), None)
        .await;
    assert_eq!(after["previous"], last, "the same as /last");
    assert_eq!(after["previous"][1]["weightKg"], 70.0, "{after}");
    assert_eq!(after["next"], Value::Null, "next stays Plus only");
}

// A phone that never heard the answer sends the workout again: it must be stored once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_workout_sent_twice_is_saved_once() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Retry press").await;
    let body = workout(&client_id(), press);
    let (first, saved) = api
        .by(&a, Method::POST, "/workouts", Some(body.clone()))
        .await;
    let (again, resaved) = api.by(&a, Method::POST, "/workouts", Some(body)).await;
    assert_eq!((first, again), (StatusCode::CREATED, StatusCode::OK));
    assert_eq!(saved["id"], resaved["id"]);
    let (_, history) = api.by(&a, Method::GET, "/workouts", None).await;
    assert_eq!(history.as_array().unwrap().len(), 1);
}

// A script can't fill the 5000-workout cap in minutes. A workout already saved still answers 200
// past the limit, or the outbox would keep sending it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn new_workouts_are_rate_limited_but_a_resend_is_not() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Limit press").await;
    let saved = workout(&client_id(), press);
    let (status, text) = api
        .by(&a, Method::POST, "/workouts", Some(saved.clone()))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    // Spend every try, as 30 workouts in a row would
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.RateLimits SET Tat = DATEADD(DAY, 1, SYSUTCDATETIME()) WHERE Bucket = @P1",
        &[&format!("workouts:{}", a.id)],
    )
    .await
    .unwrap();
    let (status, text) = api
        .by(
            &a,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{text}");
    let (status, _) = api.by(&a, Method::POST, "/workouts", Some(saved)).await;
    assert_eq!(status, StatusCode::OK, "the resend");
    // A CSV import of years of training has its own allowance, so it isn't stopped at 30
    let (status, text) = api
        .by(
            &a,
            Method::POST,
            "/workouts?import=true",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "the import: {text}");
}

// A CSV import sends its workouts in batches: each saved as POST /workouts saves it, one sent again
// is stored once, a batch too big is refused whole, and a bad one stops the batch where it is
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_import_saves_a_batch_of_workouts() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Import press").await;
    let first = workout(&client_id(), press);
    let body = json!({ "workouts": [first.clone(), workout(&client_id(), press)] });
    let (status, answer) = api
        .by(&a, Method::POST, "/workouts/import", Some(body))
        .await;
    assert_eq!(status, StatusCode::OK, "{answer}");
    assert_eq!(answer, json!({ "saved": 2 }));
    // The file imported again: the one saved already isn't saved twice
    let again = json!({ "workouts": [first, workout(&client_id(), press)] });
    let (status, _) = api
        .by(&a, Method::POST, "/workouts/import", Some(again))
        .await;
    assert_eq!(status, StatusCode::OK);
    let (_, history) = api.by(&a, Method::GET, "/workouts", None).await;
    assert_eq!(history.as_array().unwrap().len(), 3);
    let too_many: Vec<_> = (0..26).map(|_| workout(&client_id(), press)).collect();
    let (status, _) = api
        .by(
            &a,
            Method::POST,
            "/workouts/import",
            Some(json!({ "workouts": too_many })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let mut bad = workout(&client_id(), press);
    bad["exercises"][0]["sets"][0]["reps"] = json!(0);
    let stops =
        json!({ "workouts": [workout(&client_id(), press), bad, workout(&client_id(), press)] });
    let (status, text) = api
        .by(&a, Method::POST, "/workouts/import", Some(stops))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{text}");
    let (_, history) = api.by(&a, Method::GET, "/workouts", None).await;
    assert_eq!(
        history.as_array().unwrap().len(),
        4,
        "the one before the bad one"
    );
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn two_factor_asks_for_a_code_and_each_recovery_code_works_once() {
    let api = api().await;
    let a = api.member().await;
    let recovery = api.turn_on_2fa(&a).await.swap_remove(0);
    // Turning it on ended every session made without a code
    assert_eq!(
        api.by(&a, Method::GET, "/account", None).await.0,
        StatusCode::UNAUTHORIZED
    );

    // The password alone now gets a challenge, not a session
    let challenge = |body: Value| body["challenge"].as_str().unwrap().to_string();
    let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
    let body: Value = res.json().await.unwrap();
    assert!(body["accessToken"].is_null(), "{body}");
    let verify = json!({ "challenge": challenge(body), "code": recovery });
    let (status, body) = api
        .call(Method::POST, "/auth/2fa/verify", None, &a.ip, Some(verify))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["accessToken"].is_string());

    // The same recovery code a second time is refused
    let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
    let verify = json!({ "challenge": challenge(res.json().await.unwrap()), "code": recovery });
    let (status, _) = api
        .call(Method::POST, "/auth/2fa/verify", None, &a.ip, Some(verify))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// use_totp_code's recovery path (spend_recovery_code): past the wrong-code cap a 6-digit code is
// refused, but a recovery code still gets the member in and gives them their tries back
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_recovery_code_still_works_after_too_many_wrong_codes() {
    let api = api().await;
    let a = api.member().await;
    let recovery = api.turn_on_2fa(&a).await.swap_remove(0);
    // Straight to the cap: 10 wrong codes through the API would hit the 5-a-minute rate limit first
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET TotpFailures = @P1 WHERE Id = @P2",
        &[&MAX_TOTP_FAILURES, &a.id],
    )
    .await
    .unwrap();

    let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
    let body: Value = res.json().await.unwrap();
    let challenge = body["challenge"].as_str().unwrap().to_string();
    let verify = |code: &str| json!({ "challenge": challenge, "code": code });
    let (status, text) = api
        .call(
            Method::POST,
            "/auth/2fa/verify",
            None,
            &a.ip,
            Some(verify("123456")),
        )
        .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{text}");
    let (status, text) = api
        .call(
            Method::POST,
            "/auth/2fa/verify",
            None,
            &a.ip,
            Some(verify(&recovery)),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let row = one_row(
        &mut db,
        "SELECT TotpFailures FROM dbo.Users WHERE Id = @P1",
        &[&a.id],
    )
    .await
    .unwrap()
    .unwrap();
    assert_eq!(row.get::<i32, _>("TotpFailures"), Some(0));
}

// What the routine editor sends comes back the same: every exercise, in order, with its targets.
// Saving an edit replaces them, and nobody else sees or changes the routine
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_routine_keeps_its_exercises_in_order_with_their_targets() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Routine press").await;
    let row = api.own_exercise(&a, "Routine row").await;
    let item = |id: i32, sets: i32, rest: Value| {
        let mut e = json!({ "exerciseId": id, "sets": sets });
        e.as_object_mut()
            .unwrap()
            .extend(rest.as_object().unwrap().clone());
        e
    };
    let body = json!({ "name": "Upper A", "exercises": [
        item(press, 4, json!({ "reps": 8, "weightKg": 82.5, "rir": 2, "supersetWithNext": true })),
        item(row, 3, json!({})),
    ]});
    let (status, text) = api.by(&a, Method::POST, "/routines", Some(body)).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    let saved = |exercise_id: i32, name: &str, sets: i32, rest: Value| {
        let mut e = json!({ "exerciseId": exercise_id, "name": name, "equipment": null, "sets": sets,
            "reps": null, "weightKg": null, "rir": null, "supersetWithNext": false });
        e.as_object_mut()
            .unwrap()
            .extend(rest.as_object().unwrap().clone());
        e
    };
    let (_, list) = api.by(&a, Method::GET, "/routines", None).await;
    assert_eq!(list.as_array().unwrap().len(), 1, "{list}");
    assert_eq!(list[0]["name"], "Upper A");
    assert_eq!(
        list[0]["exercises"],
        json!([
            saved(
                press,
                "Routine press",
                4,
                json!({ "reps": 8, "weightKg": 82.5, "rir": 2, "supersetWithNext": true })
            ),
            saved(row, "Routine row", 3, json!({})),
        ])
    );

    // An edit: the row first now, and the press without its targets
    let id = list[0]["id"].as_i64().unwrap();
    let edit = json!({ "name": "Upper B", "exercises": [item(row, 5, json!({ "reps": 10 })), item(press, 2, json!({}))] });
    let (status, text) = api
        .by(
            &a,
            Method::PUT,
            &format!("/routines/{id}"),
            Some(edit.clone()),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let (_, list) = api.by(&a, Method::GET, "/routines", None).await;
    assert_eq!(list[0]["name"], "Upper B");
    assert_eq!(
        list[0]["exercises"],
        json!([
            saved(row, "Routine row", 5, json!({ "reps": 10 })),
            saved(press, "Routine press", 2, json!({})),
        ])
    );

    let b = api.member().await;
    let (_, theirs) = api.by(&b, Method::GET, "/routines", None).await;
    assert_eq!(theirs, json!([]));
    let at = format!("/routines/{id}");
    let (status, _) = api.by(&b, Method::PUT, &at, Some(edit)).await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "A's exercises aren't B's to use"
    );
    // With an exercise B may use, the routine itself still isn't B's
    let squat = api.own_exercise(&b, "Routine squat").await;
    let edit = json!({ "name": "Taken", "exercises": [item(squat, 3, json!({}))] });
    let (status, _) = api.by(&b, Method::PUT, &at, Some(edit)).await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "another member can't change it"
    );
    let (status, _) = api.by(&b, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "nor delete it");
    let (status, _) = api.by(&a, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = api.by(&a, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "already gone");
}

// A date of birth given at sign-up waits on the account, not in the emailed link, and moves to the
// health profile when the email is confirmed: with a resent link too. Confirming again can't bring
// it back once deleted. One in the future, or under 16, is refused with no account made
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_birth_date_given_at_sign_up_is_saved_once_the_email_is_confirmed() {
    let api = api().await;
    let ip = new_ip();
    let email = format!("member-{}@test.invalid", unique());
    let body = |d: &str| json!({ "firstName": "New", "lastName": "Member", "email": email, "password": PASSWORD, "birthDate": d });
    let register = |d: String| api.call(Method::POST, "/auth/register", None, &ip, Some(body(&d)));
    let mut none = body("");
    none.as_object_mut().unwrap().remove("birthDate");
    assert_eq!(
        api.call(Method::POST, "/auth/register", None, &ip, Some(none))
            .await
            .0,
        StatusCode::UNPROCESSABLE_ENTITY,
        "no date at all"
    );
    let ten = (Day(Day::today().0 - 10.years())).to_string();
    for (date, why) in [
        ("2999-01-01".to_string(), "not born yet"),
        (ten, "10 years old"),
    ] {
        let (status, text) = register(date).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{why}");
        assert_eq!(api.user_id(&email).await, None, "no account made: {why}");
        if why == "10 years old" {
            assert!(text.to_string().contains("16 or over"), "{text}");
        }
    }
    let (status, text) = register("1990-05-17".into()).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    // Logging in before confirming sends a new link; that one works as well as the first
    assert_eq!(
        api.login(&email, PASSWORD, &ip, false).await.status(),
        StatusCode::CONFLICT
    );
    let id = api.user_id(&email).await.unwrap();
    let link = make_verify_token(id, &api.state.jwt_secret).unwrap();
    let confirm = || {
        api.call(
            Method::POST,
            "/auth/verify",
            None,
            &ip,
            Some(json!({ "token": link })),
        )
    };
    assert_eq!(confirm().await.0, StatusCode::OK);
    let res = api.login(&email, PASSWORD, &ip, false).await;
    let token = res.json::<Value>().await.unwrap()["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let health = || api.call(Method::GET, "/me/health", Some(&token), &ip, None);
    assert_eq!(health().await.1["birthDate"], "1990-05-17");
    // Deleted, then the link opened again: it stays deleted
    let (status, _) = api
        .call(Method::DELETE, "/me/health", Some(&token), &ip, None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(confirm().await.0, StatusCode::OK);
    assert_eq!(
        health().await.1["birthDate"],
        Value::Null,
        "not brought back"
    );
}

// A member's own macros come back as saved; one on its own is refused; an app from before own
// macros, which sends none of them, can still save
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn own_macros_are_kept_and_an_older_app_can_still_save() {
    let api = api().await;
    let a = api.member().await;
    let mine =
        json!({ "goal": "maintain", "proteinTargetG": 180, "carbsTargetG": 250, "fatTargetG": 70 });
    let (status, text) = api.by(&a, Method::PUT, "/me/health", Some(mine)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (_, saved) = api.by(&a, Method::GET, "/me/health", None).await;
    assert_eq!(
        [
            &saved["proteinTargetG"],
            &saved["carbsTargetG"],
            &saved["fatTargetG"]
        ],
        [&json!(180), &json!(250), &json!(70)],
        "{saved}"
    );

    let only_protein = json!({ "goal": "maintain", "proteinTargetG": 180 });
    let (status, _) = api
        .by(&a, Method::PUT, "/me/health", Some(only_protein))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let older = json!({ "goal": "bulk", "kcalTarget": 2500 });
    let (status, text) = api.by(&a, Method::PUT, "/me/health", Some(older)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn water_is_one_total_a_day_that_only_its_member_sees() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let today = Day::today();
    let day = |d: Day| format!("/me/water?date={d}");
    let put = |d: Day, ml: i32| Some(json!({ "date": d.to_string(), "ml": ml }));

    let (status, w) = api.by(&a, Method::GET, &day(today), None).await;
    assert_eq!(
        (status, &w["ml"]),
        (StatusCode::OK, &json!(0)),
        "none logged"
    );
    for ml in [500, 750] {
        let (status, text) = api.by(&a, Method::PUT, "/me/water", put(today, ml)).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    }
    let (_, w) = api.by(&a, Method::GET, &day(today), None).await;
    assert_eq!(w["ml"], 750, "the second total replaces the first");
    let yesterday = today.plus(-1);
    let (_, w) = api.by(&a, Method::GET, &day(yesterday), None).await;
    assert_eq!(w["ml"], 0, "another day is untouched");
    let (_, w) = api.by(&b, Method::GET, &day(today), None).await;
    assert_eq!(w["ml"], 0, "another member doesn't see it");

    for body in [
        put(today, -1),
        put(today, 10_001),
        put(today.plus(-4000), 500),
    ] {
        let (status, _) = api.by(&a, Method::PUT, "/me/water", body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }

    let (_, export) = api.by(&a, Method::GET, "/me/export", None).await;
    assert_eq!(
        export["water"],
        json!([{ "date": today.to_string(), "ml": 750 }])
    );

    let (status, _) = api.by(&a, Method::DELETE, "/me/health", None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, w) = api.by(&a, Method::GET, &day(today), None).await;
    assert_eq!(w["ml"], 0, "deleting health data deletes water");
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_measurement_is_one_value_a_day_and_part_that_only_its_member_sees() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let today = Day::today();
    let put = |d: Day, part: &str, cm: f64| {
        Some(json!({ "date": d.to_string(), "part": part, "cm": cm }))
    };
    let path = "/me/measurements";

    for (part, cm) in [("waist", 82.0), ("waist", 81.5), ("arm", 38.0)] {
        let (status, text) = api.by(&a, Method::PUT, path, put(today, part, cm)).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    }
    let (status, list) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(status, StatusCode::OK);
    let logged = json!([
        { "date": today.to_string(), "part": "arm", "cm": 38.0 },
        { "date": today.to_string(), "part": "waist", "cm": 81.5 },
    ]);
    assert_eq!(list, logged, "the second waist replaces the first");
    let (_, list) = api.by(&b, Method::GET, path, None).await;
    assert_eq!(list, json!([]), "another member doesn't see them");
    let other = format!("{path}/{today}/arm");
    let (status, _) = api.by(&b, Method::DELETE, &other, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "or delete them");

    for body in [
        put(today, "neck", 40.0),
        put(today, "waist", 9.9),
        put(today, "waist", 300.1),
        put(today.plus(-4000), "waist", 80.0),
    ] {
        let (status, _) = api.by(&a, Method::PUT, path, body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }

    let (_, export) = api.by(&a, Method::GET, "/me/export", None).await;
    assert_eq!(export["measurements"], logged);

    let (status, _) = api.by(&a, Method::DELETE, &other, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, list) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(list.as_array().unwrap().len(), 1, "the arm is gone");

    let (status, _) = api.by(&a, Method::DELETE, "/me/health", None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, list) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(list, json!([]), "deleting health data deletes measurements");
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn free_members_keep_to_the_free_limits_and_plus_routes_refuse_them() {
    let api = api().await;
    let a = api.member().await;
    let first = api.own_exercise(&a, "Own exercise 1").await;
    for n in 2..=5 {
        api.own_exercise(&a, &format!("Own exercise {n}")).await;
    }
    let sixth =
        json!({ "name": "Own exercise 6", "primaryMuscles": ["chest"], "secondaryMuscles": [] });
    assert_eq!(
        api.by(&a, Method::POST, "/me/exercises", Some(sixth))
            .await
            .0,
        StatusCode::FORBIDDEN
    );

    let routine = |n: i32| json!({ "name": format!("Routine {n}"), "exercises": [{ "exerciseId": first, "sets": 3 }] });
    for n in 1..=3 {
        assert_eq!(
            api.by(&a, Method::POST, "/routines", Some(routine(n)))
                .await
                .0,
            StatusCode::CREATED
        );
    }
    assert_eq!(
        api.by(&a, Method::POST, "/routines", Some(routine(4)))
            .await
            .0,
        StatusCode::FORBIDDEN
    );

    let progress = format!("/exercises/{first}/progress");
    assert_eq!(
        api.by(&a, Method::GET, &progress, None).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        api.by(&a, Method::GET, "/food/barcode/12345678", None)
            .await
            .0,
        StatusCode::FORBIDDEN
    );
}

// Plus lasts while Stripe is paid or still trying to be (past_due), and stops when it says so
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn plus_stops_when_the_subscription_does() {
    let api = api().await;
    let a = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    for (membership, plus) in [
        ("active", true),
        ("trialing", true),
        ("past_due", true),
        ("canceled", false),
        ("unpaid", false),
        ("incomplete_expired", false),
    ] {
        db.execute(
            "UPDATE dbo.Users SET MembershipStatus = @P1 WHERE Id = @P2",
            &[&membership, &a.id],
        )
        .await
        .unwrap();
        let (status, _) = api.by(&a, Method::GET, "/me/recipes", None).await;
        let expected = if plus {
            StatusCode::OK
        } else {
            StatusCode::FORBIDDEN
        };
        assert_eq!(status, expected, "{membership}: a Plus page");
        let (_, account) = api.by(&a, Method::GET, "/account", None).await;
        assert_eq!(
            account["plus"],
            json!(plus),
            "{membership}: what the app shows"
        );
    }
}

// Recipes are Plus only, kept apart from plain saved meals (an older app would log a recipe's every
// serving at once), and only their owner can change or delete one
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn recipes_are_plus_only_and_apart_from_saved_meals() {
    let api = api().await;
    let a = api.member().await;
    let b = api.member().await;
    let chicken =
        json!({ "name": "Chicken", "kcal": 500, "proteinG": 90.0, "carbsG": 0.0, "fatG": 10.0 });
    let recipe = |servings: i32| json!({ "name": " Chicken pasta ", "servings": servings, "method": "Cook.\nServe.", "foods": [chicken] });
    let (status, _) = api.by(&a, Method::GET, "/me/recipes", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "free: no recipes");
    let (status, _) = api
        .by(&a, Method::POST, "/me/recipes", Some(recipe(2)))
        .await;
    assert_eq!(status, StatusCode::FORBIDDEN, "free: can't make one");

    let mut db = connect(&api.state).await.unwrap();
    for m in [&a, &b] {
        db.execute(
            "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
            &[&m.id],
        )
        .await
        .unwrap();
    }
    let (status, text) = api
        .by(&a, Method::POST, "/me/recipes", Some(recipe(2)))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    let oats = json!({ "name": "Oats", "foods": [chicken] });
    let (status, text) = api.by(&a, Method::POST, "/me/meals", Some(oats)).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");

    let (_, recipes) = api.by(&a, Method::GET, "/me/recipes", None).await;
    let id = recipes[0]["id"].as_i64().unwrap();
    assert_eq!(
        recipes,
        json!([{ "id": id, "name": "Chicken pasta", "servings": 2, "method": "Cook.\nServe.", "foods": [chicken] }])
    );
    let (_, meals) = api.by(&a, Method::GET, "/me/meals", None).await;
    let oats_id = meals[0]["id"].as_i64().unwrap();
    assert_eq!(
        meals,
        json!([{ "id": oats_id, "name": "Oats", "foods": [chicken] }]),
        "no recipe, and no servings or method: what an older app expects"
    );

    // Editing replaces the name, servings, method and foods
    let rice = json!({ "name": "Rice", "kcal": 300, "proteinG": 6.0, "carbsG": 66.0, "fatG": 1.0 });
    let edited = json!({ "name": "Chicken rice", "servings": 4, "foods": [chicken, rice] });
    let at = format!("/me/recipes/{id}");
    let (status, text) = api.by(&a, Method::PUT, &at, Some(edited)).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let (_, recipes) = api.by(&a, Method::GET, "/me/recipes", None).await;
    assert_eq!(
        recipes,
        json!([{ "id": id, "name": "Chicken rice", "servings": 4, "method": "", "foods": [chicken, rice] }])
    );
    // A plain saved meal isn't a recipe, and can't be made one
    let (status, _) = api
        .by(
            &a,
            Method::PUT,
            &format!("/me/recipes/{oats_id}"),
            Some(recipe(2)),
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    // Another member can't change or delete it
    let (status, _) = api.by(&b, Method::PUT, &at, Some(recipe(1))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = api.by(&b, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, recipes) = api.by(&a, Method::GET, "/me/recipes", None).await;
    assert_eq!(recipes[0]["name"], "Chicken rice", "still a's, unchanged");
    // Nor can the saved-meal route, which doesn't ask for Plus, delete a recipe
    let (status, _) = api
        .by(&a, Method::DELETE, &format!("/me/meals/{id}"), None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "a recipe isn't a saved meal");

    let (status, _) = api.by(&a, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, recipes) = api.by(&a, Method::GET, "/me/recipes", None).await;
    assert_eq!(recipes, json!([]));
    let (_, meals) = api.by(&a, Method::GET, "/me/meals", None).await;
    assert_eq!(meals.as_array().unwrap().len(), 1, "the saved meal stays");
}

// The 100-recipe cap holds when the last places are asked for all at once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_recipe_cap_holds_when_several_arrive_at_once() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
        &[&m.id],
    )
    .await
    .unwrap();
    set_user(&mut db, m.id).await.unwrap();
    // 98 recipes already, so 2 places are left
    db.execute(
        "INSERT INTO dbo.SavedMeals (UserId, Name, Servings)
         SELECT @P1, CONCAT(N'Old ', a.d * 10 + b.d), 1
         FROM (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) a(d),
              (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) b(d)
         WHERE a.d * 10 + b.d < 98",
        &[&m.id],
    )
    .await
    .unwrap();
    let recipe = json!({ "name": "New", "servings": 1, "foods": [
        { "name": "Oats", "kcal": 300, "proteinG": 10.0, "carbsG": 50.0, "fatG": 5.0 }
    ] });
    let mut sent = tokio::task::JoinSet::new();
    for _ in 0..8 {
        let req = api
            .http
            .post(format!("{}/me/recipes", api.base))
            .bearer_auth(&m.token)
            .header("x-forwarded-for", &m.ip)
            .json(&recipe);
        sent.spawn(async move { req.send().await.unwrap().status() });
    }
    let mut created = 0;
    while let Some(status) = sent.join_next().await {
        let status = status.unwrap();
        assert!(
            status == StatusCode::CREATED || status == StatusCode::BAD_REQUEST,
            "{status}"
        );
        created += usize::from(status == StatusCode::CREATED);
    }
    assert_eq!(created, 2, "only the 2 places left");
    let kept = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.SavedMeals WHERE UserId = @P1 AND Servings IS NOT NULL",
        &[&m.id],
    )
    .await
    .unwrap();
    assert_eq!(kept, 100);
}

// Sends 8 POSTs to `path` at once (body(i) for the i-th) and counts how many were created.
// Every other answer must be the cap's 400 or 403
async fn race(api: &Api, m: &Member, path: &str, body: impl Fn(usize) -> Value) -> usize {
    let mut sent = tokio::task::JoinSet::new();
    for i in 0..8 {
        let req = api
            .http
            .post(format!("{}{path}", api.base))
            .bearer_auth(&m.token)
            .header("x-forwarded-for", &m.ip)
            .json(&body(i));
        sent.spawn(async move { req.send().await.unwrap().status() });
    }
    let mut created = 0;
    while let Some(status) = sent.join_next().await {
        let status = status.unwrap();
        assert!(
            [
                StatusCode::CREATED,
                StatusCode::OK, // stored already
                StatusCode::BAD_REQUEST,
                StatusCode::FORBIDDEN
            ]
            .contains(&status),
            "{status}"
        );
        created += usize::from(status == StatusCode::CREATED);
    }
    created
}

// A free member's 3-routine cap holds when the last place is asked for all at once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_free_routine_cap_holds_when_several_arrive_at_once() {
    let api = api().await;
    let m = api.member().await;
    let press = api.own_exercise(&m, "Race press").await;
    let routine = |i: usize| json!({ "name": format!("R{i}"), "exercises": [{ "exerciseId": press, "sets": 3 }] });
    for i in 0..2 {
        let (status, text) = api
            .by(&m, Method::POST, "/routines", Some(routine(100 + i)))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    }
    assert_eq!(
        race(&api, &m, "/routines", routine).await,
        1,
        "only the 1 place left"
    );
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, m.id).await.unwrap();
    let kept = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Routines WHERE UserId = @P1",
        &[&m.id],
    )
    .await
    .unwrap();
    assert_eq!(kept, 3);
}

// A free member's 5 own exercises cap holds when the last place is asked for all at once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_free_own_exercise_cap_holds_when_several_arrive_at_once() {
    let api = api().await;
    let m = api.member().await;
    for i in 0..4 {
        api.own_exercise(&m, &format!("Old {i}")).await;
    }
    // Different names, so the duplicate-name check can't be what stops them
    let exercise = |i: usize| json!({ "name": format!("New {i}"), "primaryMuscles": ["chest"], "secondaryMuscles": [] });
    assert_eq!(
        race(&api, &m, "/me/exercises", exercise).await,
        1,
        "only the 1 place left"
    );
    let mut db = connect(&api.state).await.unwrap();
    let kept = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Exercises WHERE OwnerUserId = @P1",
        &[&m.id],
    )
    .await
    .unwrap();
    assert_eq!(kept, 5);
}

// The 100 saved-meal cap holds when the last places are asked for all at once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_saved_meal_cap_holds_when_several_arrive_at_once() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, m.id).await.unwrap();
    // 98 saved meals already, so 2 places are left
    db.execute(
        "INSERT INTO dbo.SavedMeals (UserId, Name)
         SELECT @P1, CONCAT(N'Old ', a.d * 10 + b.d)
         FROM (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) a(d),
              (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) b(d)
         WHERE a.d * 10 + b.d < 98",
        &[&m.id],
    )
    .await
    .unwrap();
    let meal = |i: usize| {
        json!({ "name": format!("New {i}"), "foods": [
        { "name": "Oats", "kcal": 300, "proteinG": 10.0, "carbsG": 50.0, "fatG": 5.0 }
    ] })
    };
    assert_eq!(
        race(&api, &m, "/me/meals", meal).await,
        2,
        "only the 2 places left"
    );
    let kept = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.SavedMeals WHERE UserId = @P1 AND Servings IS NULL",
        &[&m.id],
    )
    .await
    .unwrap();
    assert_eq!(kept, 100);
}

// Changing the password signs out every other session, and only the new password logs in
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn changing_the_password_ends_old_sessions() {
    let api = api().await;
    let m = api.member().await;
    let new = "a-brand-new-long-passphrase-9";
    let wrong = json!({ "current": "not-the-password", "new": new });
    let (status, _) = api
        .by(&m, Method::POST, "/auth/password", Some(wrong))
        .await;
    assert_ne!(status, StatusCode::OK, "the current password is checked");
    let change = json!({ "current": PASSWORD, "new": new });
    let (status, body) = api
        .by(&m, Method::POST, "/auth/password", Some(change))
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, _) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "the old token is dead");
    let fresh = body["accessToken"].as_str().unwrap();
    let (status, _) = api
        .call(Method::GET, "/account", Some(fresh), &m.ip, None)
        .await;
    assert_eq!(status, StatusCode::OK, "this device gets a new token");
    assert_ne!(
        api.login(&m.email, PASSWORD, &m.ip, false).await.status(),
        StatusCode::OK
    );
    assert_eq!(
        api.login(&m.email, new, &m.ip, false).await.status(),
        StatusCode::OK
    );
}

// Turning 2FA off needs both the password and a code from the authenticator app
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn turning_2fa_off_needs_the_password_and_a_code() {
    let api = api().await;
    let m = api.member().await;
    let recovery = api.turn_on_2fa(&m).await;
    // Turning it on ended the session: sign in again, with a recovery code, so the app's code is unused
    let (_, challenge) = api
        .call(
            Method::POST,
            "/auth/login",
            None,
            &m.ip,
            Some(json!({ "email": m.email, "password": PASSWORD })),
        )
        .await;
    let verify = json!({ "challenge": challenge["challenge"], "code": recovery[0] });
    let (status, signed_in) = api
        .call(Method::POST, "/auth/2fa/verify", None, &m.ip, Some(verify))
        .await;
    assert_eq!(status, StatusCode::OK, "{signed_in}");
    let m = Member {
        token: signed_in["accessToken"].as_str().unwrap().into(),
        ..m
    };
    let mut db = connect(&api.state).await.unwrap();
    let sealed = one_row(
        &mut db,
        "SELECT TotpSecret FROM dbo.Users WHERE Id = @P1",
        &[&m.id],
    )
    .await
    .unwrap()
    .and_then(|r| r.get::<&str, _>(0).map(String::from))
    .unwrap();
    let code = make_totp(
        open_secret(&api.state.totp_key, m.id, &sealed).unwrap(),
        &m.email,
    )
    .unwrap()
    .generate_current()
    .to_string();
    let off = |password: &str, code: &str| Some(json!({ "password": password, "code": code }));
    let (status, _) = api
        .by(
            &m,
            Method::POST,
            "/auth/2fa/disable",
            off("not-the-password", &code),
        )
        .await;
    assert_ne!(status, StatusCode::OK, "the password is checked");
    let wrong = if code == "000000" { "111111" } else { "000000" };
    let (status, _) = api
        .by(&m, Method::POST, "/auth/2fa/disable", off(PASSWORD, wrong))
        .await;
    assert_ne!(status, StatusCode::OK, "the code is checked");
    let (status, text) = api
        .by(&m, Method::POST, "/auth/2fa/disable", off(PASSWORD, &code))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let body: Value = api
        .login(&m.email, PASSWORD, &m.ip, false)
        .await
        .json()
        .await
        .unwrap();
    assert!(
        body["accessToken"].is_string() && body["challenge"].is_null(),
        "no 2FA now: {body}"
    );
}

// An admin's reset link turns off 2FA, so it's only for members who are not and never were admins
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn only_plain_members_get_an_admins_reset_link() {
    let api = api().await;
    let (admin, m, a2) = (api.member().await, api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    api.grant(&a2, "IsAdmin").await;
    let link = |id: i32| format!("/admin/users/{id}/reset-link");
    assert_eq!(
        api.by(&admin, Method::POST, &link(m.id), None).await.0,
        StatusCode::OK
    );
    assert!(api.mailed(&m.email, "Reset your Repnetic password").await);
    assert_eq!(
        api.by(&admin, Method::POST, &link(a2.id), None).await.0,
        StatusCode::FORBIDDEN
    );
    // A former admin too: removing someone's admin first must not open their account
    let demote = Some(json!({ "role": "member" }));
    let (status, text) = api
        .by(
            &admin,
            Method::PUT,
            &format!("/admin/users/{}/role", a2.id),
            demote,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(
        api.by(&admin, Method::POST, &link(a2.id), None).await.0,
        StatusCode::FORBIDDEN
    );
}

// Coming back after deactivating gives a fresh start: tokens from before stay dead
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn reactivating_keeps_old_tokens_dead() {
    let api = api().await;
    let m = api.member().await;
    let (status, text) = api
        .by(
            &m,
            Method::DELETE,
            "/auth/delete",
            Some(json!({ "password": PASSWORD })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let back = json!({ "email": m.email, "password": PASSWORD });
    let (status, text) = api
        .call(Method::POST, "/auth/reactivate", None, &m.ip, Some(back))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        api.login(&m.email, PASSWORD, &m.ip, false).await.status(),
        StatusCode::OK
    );
}

// The same when an admin brings the account back, who can only do it once, and the member is told
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_admin_reactivating_keeps_old_tokens_dead() {
    let api = api().await;
    let (admin, m) = (api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let (status, text) = api
        .by(
            &m,
            Method::DELETE,
            "/auth/delete",
            Some(json!({ "password": PASSWORD })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let path = format!("/admin/users/{}/reactivate", m.id);
    assert_eq!(
        api.by(&admin, Method::POST, &path, None).await.0,
        StatusCode::OK
    );
    assert!(api.mailed(&m.email, "reactivated by an admin").await);
    assert_eq!(
        api.by(&admin, Method::POST, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.0,
        StatusCode::UNAUTHORIZED
    );
    assert_eq!(
        api.login(&m.email, PASSWORD, &m.ip, false).await.status(),
        StatusCode::OK
    );
}

// A webhook signed with Stripe's secret brings the member's Plus up to date; a forged one is refused
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_signed_stripe_webhook_turns_plus_on_and_a_forged_one_is_refused() {
    let api = api().await;
    let m = api.member().await;
    let customer = format!("cus_{}", unique());
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET StripeCustomerId = @P1 WHERE Id = @P2",
        &[&customer, &m.id],
    )
    .await
    .unwrap();
    let body = json!({ "type": "customer.subscription.updated", "data": { "object": { "customer": customer } } })
        .to_string();
    let send = |signature: String| {
        api.http
            .post(format!("{}/stripe/webhook", api.base))
            .header("stripe-signature", signature)
            .header("x-forwarded-for", &m.ip)
            .body(body.clone())
            .send()
    };
    let now = Timestamp::now().as_second();
    let forged = crate::stripe::sign(now, body.as_bytes(), "whsec_someone_else");
    assert_eq!(
        send(format!("t={now},v1={forged}")).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.1["plus"],
        false
    );
    let signed = crate::stripe::sign(now, body.as_bytes(), &api.state.stripe_webhook_secret);
    assert_eq!(
        send(format!("t={now},v1={signed}")).await.unwrap().status(),
        StatusCode::OK
    );
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.1["plus"],
        true
    );
}

// The webhook never came, so the database says no Plus, but Stripe still bills them: leaving asks
// Stripe first, or they'd lose the way to cancel
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_still_billed_cant_leave_even_if_the_webhook_was_missed() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET StripeCustomerId = @P1 WHERE Id = @P2",
        &[&format!("cus_{}", unique()), &m.id],
    )
    .await
    .unwrap();
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.1["plus"],
        false
    );
    let password = Some(json!({ "password": PASSWORD }));
    for path in ["/auth/delete", "/auth/erase"] {
        let (status, text) = api.by(&m, Method::DELETE, path, password.clone()).await;
        assert_eq!(status, StatusCode::CONFLICT, "{path}: {text}");
    }
    let (status, profile) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(status, StatusCode::OK, "still here and signed in");
    assert_eq!(profile["plus"], true, "and Stripe's answer was saved");
}

// The upgrade pop-up and the website's home page show the price Stripe will charge, read from Stripe
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_plus_price_comes_from_stripe() {
    let api = api().await;
    // No login: a visitor to the home page sees it too
    let anyone = api
        .http
        .get(format!("{}/billing/price", api.base))
        .send()
        .await
        .unwrap();
    assert_eq!(anyone.status(), StatusCode::OK);
    assert_eq!(
        anyone.json::<Value>().await.unwrap(),
        json!({ "amount": 999, "currency": "aud", "interval": "month", "intervalCount": 1,
            "yearly": { "amount": 7900, "currency": "aud", "interval": "year", "intervalCount": 1 } })
    );

    // No body is an app from before yearly: monthly
    for (body, price) in [
        (None, "price_none"),
        (Some(json!({ "yearly": false })), "price_none"),
        (Some(json!({ "yearly": true })), "price_year"),
    ] {
        let m = api.member().await;
        let (status, page) = api.by(&m, Method::POST, "/billing/checkout", body).await;
        assert_eq!(status, StatusCode::OK, "{page}");
        let calls = api.apple_calls.lock().unwrap();
        let (_, sent) = calls
            .iter()
            .rfind(|(k, _)| *k == "stripe-checkout")
            .unwrap();
        assert_eq!(sent["line_items[0][price]"], price);
    }
}

// Admins list, make and turn off discount codes; Stripe keeps them. Members can't, a code in use is
// refused before anything is made, and only a promotion code's id reaches Stripe's address
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn admins_make_and_turn_off_discount_codes() {
    let api = api().await;
    let (admin, member) = (api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let stripe_calls = |kind: &str| {
        let calls = api.apple_calls.lock().unwrap();
        calls
            .iter()
            .filter(|(k, _)| *k == kind)
            .map(|(_, f)| f.clone())
            .collect::<Vec<_>>()
    };

    for (method, path) in [
        (Method::GET, "/admin/discounts"),
        (Method::POST, "/admin/discounts/promo_summer/off"),
    ] {
        let (status, _) = api.by(&member, method, path, None).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
    }

    let (status, list) = api.by(&admin, Method::GET, "/admin/discounts", None).await;
    assert_eq!(status, StatusCode::OK, "{list}");
    assert_eq!(
        list,
        json!([{ "id": "promo_summer", "code": "SUMMER20", "active": true, "percentOff": 20.0,
            "duration": "repeating", "months": 3, "uses": 4, "maxUses": 50, "expiresAt": 1_900_000_000 },
          { "id": "promo_winter", "code": "WINTER10", "active": false, "percentOff": 10.0,
            "duration": "once", "months": null, "uses": 9, "maxUses": null, "expiresAt": null }])
    );

    let ends = Timestamp::now().as_second() + 86_400;
    let new = json!({ "code": " spring15 ", "percentOff": 15, "duration": "repeating", "months": 2,
        "maxUses": 10, "expiresAt": ends });
    let (status, made) = api
        .by(&admin, Method::POST, "/admin/discounts", Some(new))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{made}");
    assert_eq!(
        (
            &made["code"],
            &made["percentOff"],
            &made["months"],
            &made["maxUses"]
        ),
        (&json!("SPRING15"), &json!(15.0), &json!(2), &json!(10))
    );
    let coupon = &stripe_calls("stripe-coupon")[0];
    assert_eq!(
        (
            &coupon["percent_off"][..],
            &coupon["duration"][..],
            &coupon["duration_in_months"][..]
        ),
        ("15", "repeating", "2")
    );
    let promo = &stripe_calls("stripe-promo")[0];
    assert_eq!(promo["promotion[coupon]"], "coupon_new");
    assert_eq!(promo["code"], "SPRING15");
    assert_eq!(promo["max_redemptions"], "10");
    assert_eq!(promo["expires_at"], ends.to_string());

    // Left empty, Stripe makes one up; "once" sends no months
    let (status, made) = api
        .by(
            &admin,
            Method::POST,
            "/admin/discounts",
            Some(json!({ "percentOff": 100, "duration": "once" })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{made}");
    assert_eq!(made["code"], "AUTO1234");
    assert!(!stripe_calls("stripe-coupon")[1].contains_key("duration_in_months"));
    assert!(!stripe_calls("stripe-promo")[1].contains_key("code"));

    let (status, text) = api
        .by(
            &admin,
            Method::POST,
            "/admin/discounts",
            Some(json!({ "code": "taken", "percentOff": 10, "duration": "once" })),
        )
        .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(text, "TAKEN is already a code. Pick another.");
    let (status, _) = api
        .by(
            &admin,
            Method::POST,
            "/admin/discounts",
            Some(json!({ "percentOff": 0, "duration": "once" })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(
        stripe_calls("stripe-coupon").len(),
        2,
        "no coupon for a refused code"
    );

    let (status, _) = api
        .by(
            &admin,
            Method::POST,
            "/admin/discounts/promo_summer/off",
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let update = &stripe_calls("stripe-promo-update")[0];
    assert_eq!(
        (&update["id"][..], &update["active"][..]),
        ("promo_summer", "false")
    );
    for id in ["cus_123", "promo_", "promo_a%3Fb"] {
        let (status, _) = api
            .by(
                &admin,
                Method::POST,
                &format!("/admin/discounts/{id}/off"),
                None,
            )
            .await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{id}");
    }
    assert_eq!(stripe_calls("stripe-promo-update").len(), 1);
}

// The Plus extras the app shows come from the server, so a changed app can't show them to a free
// member: muscles further back than 30 days (/me/muscles) and the weight to try next (`next` from /best)
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn plus_extras_come_only_from_the_server() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Extras press").await;
    // Today, 10 days ago (inside 30 days, outside 7) and 60 days ago
    for days_ago in [0, 10, 60] {
        let mut w = workout(&client_id(), press);
        w["date"] = json!(Moment::now().plus_minutes(-days_ago * 24 * 60));
        let (status, text) = api.by(&a, Method::POST, "/workouts", Some(w)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    }
    let best = format!("/exercises/{press}/best");
    let extras = async || {
        let mut sets = Vec::new();
        for days in [7, 30, 365] {
            let path = format!("/me/muscles?days={days}");
            let (_, muscles) = api.by(&a, Method::GET, &path, None).await;
            sets.push(muscles[0]["sets"].clone());
        }
        let (_, bests) = api
            .by(&a, Method::GET, &format!("{best}?reps=8"), None)
            .await;
        (json!(sets), bests["next"].clone())
    };
    let (sets, next) = extras().await;
    assert_eq!(sets, json!([1.0, 2.0, 2.0]), "free: 30 days at most");
    assert_eq!(next, Value::Null, "free: no suggestion");

    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    let (sets, next) = extras().await;
    assert_eq!(sets, json!([1.0, 2.0, 3.0]), "Plus: the days asked for");
    assert_eq!(next, json!({ "topKg": 60.0, "up": true }), "every rep hit");
    let (_, bests) = api
        .by(&a, Method::GET, &format!("{best}?reps=10"), None)
        .await;
    assert_eq!(bests["next"]["up"], false, "short of the routine's 10");
}

// What's working (/me/insights): a row a week of the member's own food next to their own training.
// Free members get only what counts their weeks
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn insights_put_a_weeks_food_next_to_its_training() {
    let api = api().await;
    let a = api.member().await;
    let b = api.member().await;
    let press = api.own_exercise(&a, "Insights press").await;
    let pull_up = api.own_exercise(&a, "Insights pull-up").await;
    let theirs = api.own_exercise(&b, "Insights theirs").await;
    // Noon last week and the week before, on the Monday
    let today = Day::today();
    let monday = today.plus(-i64::from(today.0.weekday().to_monday_zero_offset()));
    let weeks_ago = |n: i64| monday.plus(-7 * n);
    let trained = async |m: &Member, date: String, exercises: Value| {
        let mut w = workout(&client_id(), press);
        w["date"] = json!(date);
        w["exercises"] = exercises;
        let (status, text) = api.by(m, Method::POST, "/workouts", Some(w)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    };
    let ate = async |m: &Member, date: Day, kcal: i32, protein: f64| {
        let food = json!({ "date": date, "meal": "lunch", "name": "Rice", "kcal": kcal,
            "proteinG": protein });
        let (status, text) = api.by(m, Method::POST, "/me/food", Some(food)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    };
    trained(
        &a,
        format!("{}T12:00:00Z", weeks_ago(1)),
        json!([
            { "exerciseId": press, "sets": [
                { "weightKg": 100.0, "reps": 30, "type": "warmup" },
                { "weightKg": 60.0, "reps": 15 },
                { "weightKg": 50.0, "reps": 15, "side": "L" },
                { "weightKg": 50.0, "reps": 15, "side": "R" },
            ] },
            { "exerciseId": pull_up, "sets": [{ "weightKg": 10.0, "reps": 6, "bodyWeightKg": 80.0 }] },
        ]),
    )
    .await;
    // 23:30 on the Sunday before that in UTC, which is already Monday 10 hours ahead
    let sunday = weeks_ago(1).plus(-1);
    trained(
        &a,
        format!("{sunday}T23:30:00Z"),
        json!([{ "exerciseId": press, "sets": [{ "weightKg": 70.0, "reps": 15 }] }]),
    )
    .await;
    // Two foods on one day and one on another: averaged over 2 days, not 3 foods or 7 days
    ate(&a, weeks_ago(1), 1500, 100.0).await;
    ate(&a, weeks_ago(1), 500, 20.0).await;
    ate(&a, sunday.plus(7), 1000, 60.0).await;
    // Someone else's
    ate(&b, weeks_ago(1), 9000, 900.0).await;
    trained(
        &b,
        format!("{}T12:00:00Z", weeks_ago(1)),
        json!([{ "exerciseId": theirs, "sets": [{ "weightKg": 200.0, "reps": 5 }] }]),
    )
    .await;

    let get = async |offset: i32| {
        let path = format!("/me/insights?offset={offset}");
        let (status, body) = api.by(&a, Method::GET, &path, None).await;
        assert_eq!(status, StatusCode::OK, "{body}");
        body
    };
    let free = get(0).await;
    assert_eq!(free["weeks"].as_array().unwrap().len(), 16);
    assert_eq!(
        free["weeks"][14],
        json!({ "week": weeks_ago(1), "foodDays": 2, "workouts": 1,
            "avgKcal": null, "avgProteinG": null, "sets": null }),
        "free: only what counts a week"
    );
    assert_eq!(
        (&free["lifts"], &free["profile"]),
        (&Value::Null, &Value::Null)
    );

    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    let plus = get(0).await;
    assert_eq!(
        plus["weeks"][14],
        json!({ "week": weeks_ago(1), "foodDays": 2, "workouts": 1,
            "avgKcal": 1500.0, "avgProteinG": 90.0, "sets": 3.0 }),
        "no warm-up, and left and right are one set"
    );
    assert_eq!(
        plus["weeks"][13],
        json!({ "week": weeks_ago(2), "foodDays": 0, "workouts": 1,
            "avgKcal": null, "avgProteinG": null, "sets": 1.0 }),
        "a week with no food"
    );
    assert_eq!(plus["weeks"][15]["workouts"], 0, "this week");
    let lifts = plus["lifts"].as_array().unwrap();
    let bests = |i: usize| {
        let all = lifts[i]["est1rmKg"].as_array().unwrap();
        assert_eq!(all.len(), 16);
        (all[13].as_f64(), all[14].as_f64())
    };
    assert_eq!(lifts.len(), 2, "not another member's: {lifts:?}");
    assert_eq!(lifts[0]["name"], "Insights press", "most done first");
    assert_eq!(bests(0), (Some(105.0), Some(90.0)));
    assert_eq!(bests(1), (None, Some(108.0)), "with the body weight");

    // In Sydney that Sunday night is Monday, so both workouts are in one week. Not run in the hours
    // Sydney's week has turned over and UTC's hasn't, when the rows are a week along
    let ahead = get(600).await;
    if ahead["weeks"][15]["week"] == json!(monday) {
        assert_eq!(ahead["weeks"][14]["workouts"], 2);
        assert_eq!(ahead["weeks"][13]["workouts"], 0);
    }
}

// Personal records (/me/records), on the free plan: the best of every exercise, newest first, by
// the same rules as a PR alert. Warm-ups and other members' sets never count, a record done again
// keeps its first day, and a pull-up goes by reps until one with weight added beats it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn records_are_each_exercises_best_by_the_pr_rules() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let (status, none) = api.by(&a, Method::GET, "/me/records", None).await;
    assert_eq!((status, none), (StatusCode::OK, json!([])));
    let press = api.own_exercise(&a, "Record press").await;
    let pull_up = api.own_exercise(&a, "Record pull-up").await;
    let push_up = api.own_exercise(&a, "Record push-up").await;
    let theirs = api.own_exercise(&b, "Their press").await;
    let log = async |m: &Member, day: &str, exercise: i32, sets: Value| {
        let mut w = workout(&client_id(), exercise);
        w["date"] = json!(format!("2026-06-{day}T09:00:00Z"));
        w["exercises"][0]["sets"] = sets;
        let (status, text) = api.by(m, Method::POST, "/workouts", Some(w)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    };
    // 90 kg × 6 (108 kg) beats the heavier 100 kg × 1 (103.3), and is done again on the 9th
    log(
        &a,
        "01",
        press,
        json!([{ "weightKg": 100.0, "reps": 1 }, { "weightKg": 100.0, "reps": 1 }]),
    )
    .await;
    log(
        &a,
        "05",
        press,
        json!([
            { "weightKg": 140.0, "reps": 5, "type": "warmup" },
            { "weightKg": 90.0, "reps": 6 }
        ]),
    )
    .await;
    log(&a, "09", press, json!([{ "weightKg": 90.0, "reps": 6 }])).await;
    // 12 reps at 80 kg (112) beats 5 kg added for 6 (102)
    log(
        &a,
        "03",
        pull_up,
        json!([
            { "weightKg": 5.0, "reps": 6, "bodyWeightKg": 80.0 },
            { "weightKg": 0.0, "reps": 10, "bodyWeightKg": 80.0 }
        ]),
    )
    .await;
    log(
        &a,
        "07",
        pull_up,
        json!([{ "weightKg": 0.0, "reps": 12, "bodyWeightKg": 80.0 }]),
    )
    .await;
    // No body weight saved: its one-rep max is 0, so only reps tell
    log(
        &a,
        "02",
        push_up,
        json!([{ "weightKg": 0.0, "reps": 20 }, { "weightKg": 0.0, "reps": 25 }]),
    )
    .await;
    log(&b, "08", theirs, json!([{ "weightKg": 200.0, "reps": 5 }])).await;

    let (status, list) = api.by(&a, Method::GET, "/me/records", None).await;
    assert_eq!(status, StatusCode::OK, "{list}");
    let ids: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["exerciseId"].as_i64().unwrap() as i32)
        .collect();
    assert_eq!(ids, [pull_up, press, push_up], "{list}");
    assert_eq!(list[0]["reps"], 12);
    assert_eq!(list[0]["est1rmKg"], Value::Null);
    assert_eq!(list[0]["at"], "2026-06-07T09:00:00Z");
    assert_eq!(list[0]["beatEarlier"], true);
    assert_eq!(
        list[0]["heaviest"],
        json!({ "weightKg": 5.0, "reps": 6, "at": "2026-06-03T09:00:00Z" })
    );
    assert_eq!(list[1]["name"], "Record press");
    assert!(
        (list[1]["est1rmKg"].as_f64().unwrap() - 108.0).abs() < 1e-9,
        "{list}"
    );
    assert_eq!(list[1]["reps"], Value::Null);
    assert_eq!(list[1]["at"], "2026-06-05T09:00:00Z", "the first time");
    assert_eq!(
        list[1]["heaviest"],
        json!({ "weightKg": 100.0, "reps": 1, "at": "2026-06-01T09:00:00Z" })
    );
    assert_eq!(list[2]["reps"], 25);
    assert_eq!(list[2]["beatEarlier"], false, "a first time is no PR");
    assert_eq!(list[2]["heaviest"], Value::Null);

    // The one-rep max is the very number the PR alert has to beat
    let (_, best) = api
        .by(&a, Method::GET, &format!("/exercises/{press}/best"), None)
        .await;
    assert_eq!(best["e1rmKg"], list[1]["est1rmKg"]);

    // 20 kg added for 8 (126.7) beats 12 reps: from then on it's a weight
    log(
        &a,
        "10",
        pull_up,
        json!([{ "weightKg": 20.0, "reps": 8, "bodyWeightKg": 80.0 }]),
    )
    .await;
    let (_, list) = api.by(&a, Method::GET, "/me/records", None).await;
    assert_eq!(list[0]["reps"], Value::Null);
    assert!((list[0]["est1rmKg"].as_f64().unwrap() - 100.0 * 38.0 / 30.0).abs() < 1e-9);
}

// The year in one picture (/me/year), on the free plan: only this member's working sets, only the
// year asked for, and a PR by the alert's rules, which look back past New Year
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_year_counts_its_own_working_sets_and_prs() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Year press").await;
    let pull_up = api.own_exercise(&a, "Year pull-up").await;
    let push_up = api.own_exercise(&a, "Year push-up").await;
    let theirs = api.own_exercise(&b, "Year theirs").await;
    let log = async |m: &Member, at: &str, exercise: i32, sets: Value| {
        let mut w = workout(&client_id(), exercise);
        w["date"] = json!(at);
        w["exercises"][0]["sets"] = sets;
        let (status, text) = api.by(m, Method::POST, "/workouts", Some(w)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    };
    // The year before, in Sydney (UTC+11): 23:30 on 31 December
    let before = json!([{ "weightKg": 90.0, "reps": 6 }]);
    log(&a, "2024-12-31T12:30:00Z", press, before).await;
    // 00:30 on 1 January there: no better than last year's, and its warm-up is
    log(
        &a,
        "2024-12-31T13:30:00Z",
        press,
        json!([
            { "weightKg": 200.0, "reps": 5, "type": "warmup" },
            { "weightKg": 90.0, "reps": 6 }
        ]),
    )
    .await;
    let beats = json!([{ "weightKg": 100.0, "reps": 6 }]);
    log(&a, "2025-03-05T09:00:00Z", press, beats).await;
    // 80 kg of the member and nothing added: volume, but no weight to show as a best lift
    let pull_ups = json!([{ "weightKg": 0.0, "reps": 10, "bodyWeightKg": 80.0 }]);
    log(&a, "2025-04-05T09:00:00Z", pull_up, pull_ups).await;
    // No body weight saved: a PR by its reps
    for (at, reps) in [("2025-05-05T09:00:00Z", 20), ("2025-05-07T09:00:00Z", 25)] {
        let sets = json!([{ "weightKg": 0.0, "reps": reps }]);
        log(&a, at, push_up, sets).await;
    }
    // The first set with a body weight, on fewer reps: nothing to beat on that measure yet, so no PR
    let first = json!([{ "weightKg": 0.0, "reps": 5, "bodyWeightKg": 80.0 }]);
    log(&a, "2025-05-09T09:00:00Z", push_up, first).await;
    // The next year, and someone else's
    let heavy = json!([{ "weightKg": 150.0, "reps": 5 }]);
    log(&a, "2025-12-31T13:30:00Z", press, heavy.clone()).await;
    log(&b, "2025-06-01T09:00:00Z", theirs, heavy).await;

    let path = "/me/year?from=2024-12-31T13:00:00.000Z&to=2025-12-31T13:00:00.000Z";
    let (status, year) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(status, StatusCode::OK, "{year}");
    assert_eq!(year["workouts"].as_array().unwrap().len(), 6, "{year}");
    let mut records = year["records"].as_array().unwrap().clone();
    records.sort_by_key(|at| at.to_string());
    assert_eq!(
        records,
        ["2025-03-05T09:00:00Z", "2025-05-07T09:00:00Z"],
        "a first time, an equal and a warm-up are none"
    );
    assert_eq!(year["durationSec"], 6 * 3600);
    assert_eq!(
        year["volumeKg"],
        90.0 * 6.0 + 100.0 * 6.0 + 80.0 * 10.0 + 80.0 * 5.0
    );
    assert_eq!(
        year["lifts"],
        json!([{ "name": "Year press", "est1rmKg": 120.0 }])
    );
    assert_eq!(year["muscle"], "chest");

    // Nothing logged, and more than a year asked for
    let path = "/me/year?from=2020-01-01T00:00:00Z&to=2021-01-01T00:00:00Z";
    let (_, none) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(
        none,
        json!({ "workouts": [], "records": [], "durationSec": 0, "volumeKg": 0.0,
            "lifts": [], "muscle": null })
    );
    let path = "/me/year?from=2020-01-01T00:00:00Z&to=2025-01-01T00:00:00Z";
    let (status, _) = api.by(&a, Method::GET, path, None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// The Plus progress chart has a point per workout and when it began, so the app labels each in the
// member's own time zone. Two workouts on one Sydney day stay two points, not one
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn progress_has_a_point_per_workout_with_its_start_time() {
    let api = api().await;
    let a = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = 'active' WHERE Id = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    let press = api.own_exercise(&a, "Progress press").await;
    // 10 am and 11 am in Sydney (UTC+10 in June): the same day there, and in London
    for (at, kg) in [
        ("2026-06-01T00:00:00Z", 60.0),
        ("2026-06-01T01:00:00Z", 70.0),
    ] {
        let mut w = workout(&client_id(), press);
        w["date"] = json!(at);
        w["exercises"][0]["sets"][0]["weightKg"] = json!(kg);
        let (status, text) = api.by(&a, Method::POST, "/workouts", Some(w)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    }
    let (status, points) = api
        .by(
            &a,
            Method::GET,
            &format!("/exercises/{press}/progress"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{points}");
    let at: Vec<_> = points
        .as_array()
        .unwrap()
        .iter()
        .map(|p| &p["at"])
        .collect();
    assert_eq!(
        at,
        [
            &json!("2026-06-01T00:00:00Z"),
            &json!("2026-06-01T01:00:00Z")
        ],
        "{points}"
    );
    // Oldest first
    assert!(points[0]["est1rmKg"].as_f64() < points[1]["est1rmKg"].as_f64());
    assert_eq!(points[0]["reps"], Value::Null, "every set had a weight");
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn deleting_an_account_erases_it_and_everything_it_owns() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Erase press").await;
    let today = Day::today().to_string();
    let food = json!({ "date": today, "meal": "lunch", "name": "Oats", "kcal": 300, "proteinG": 10.0, "carbsG": 50.0, "fatG": 5.0 });
    let routine =
        json!({ "name": "Erase routine", "exercises": [{ "exerciseId": press, "sets": 3 }] });
    for (method, path, body) in [
        (Method::POST, "/workouts", workout(&client_id(), press)),
        (
            Method::POST,
            "/workouts?import=true",
            workout(&client_id(), press),
        ),
        (Method::POST, "/me/food", food),
        (
            Method::PUT,
            "/me/weights",
            json!({ "date": today, "kg": 80.0 }),
        ),
        (
            Method::PUT,
            "/me/water",
            json!({ "date": today, "ml": 500 }),
        ),
        // Left behind, it would stop the account's row going (foreign key)
        (
            Method::PUT,
            "/me/measurements",
            json!({ "date": today, "part": "waist", "cm": 80.0 }),
        ),
        (Method::POST, "/routines", routine),
        // As would these
        (Method::PUT, "/me/draft", draft(&client_id(), 0, "{}")),
        (
            Method::PUT,
            "/me/reminders",
            json!({ "zone": "UTC", "weigh": { "hour": 7 } }),
        ),
    ] {
        let (status, text) = api.by(&a, method, path, Some(body)).await;
        assert!(status.is_success(), "{path}: {status} {text}");
    }
    // A PT who coaches this member, and someone this member invited as a PT. Left behind, they'd
    // stop the account's row going (foreign keys)
    let pt = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "INSERT INTO dbo.Coaching (CoachId, Email, ClientId, Status)
         VALUES (@P1, @P2, @P3, 'active'), (@P3, 'someone@test.invalid', NULL, 'invited')",
        &[&pt.id, &a.email, &a.id],
    )
    .await
    .unwrap();

    // And what they wrote to each other
    db.execute(
        "INSERT INTO dbo.Messages (LinkId, FromCoach, Body, SendId)
         SELECT Id, 1, 'Hello', 'erase' FROM dbo.Coaching WHERE ClientId = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    add_phone(&api, &a, "http://127.0.0.1:9/erase").await;

    // Leaving with Plus spends the billing budget; this member never joined, so make their count here
    db.execute(
        "INSERT INTO dbo.RateLimits (Bucket, Tat) VALUES (@P1, SYSUTCDATETIME())",
        &[&format!("billing:{}", a.id)],
    )
    .await
    .unwrap();
    let (status, text) = api
        .by(
            &a,
            Method::DELETE,
            "/auth/erase",
            Some(json!({ "password": PASSWORD })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(
        api.user_id(&a.email).await,
        None,
        "the member's row is gone"
    );
    let links = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Coaching WHERE CoachId = @P1 OR ClientId = @P1 OR Email = @P2",
        &[&a.id, &a.email],
    )
    .await
    .unwrap();
    assert_eq!(links, 0, "their PT links went too");
    let left = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Messages m
         WHERE NOT EXISTS (SELECT 1 FROM dbo.Coaching c WHERE c.Id = m.LinkId)
            OR m.SendId = 'erase'",
        &[],
    )
    .await
    .unwrap();
    assert_eq!(left, 0, "and the messages in them");
    assert_eq!(phones(&api, &a).await, 0, "and the phones they notified");
    // Their rate-limit counts name them by email (the sign-up's confirmation mail made one). Checked
    // before the login below, which counts a try against the now unknown email like any other
    let named = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.RateLimits WHERE CHARINDEX(@P1, Bucket) > 0",
        &[&a.email],
    )
    .await
    .unwrap();
    assert_eq!(named, 0, "nothing with their email is left");
    let by_id = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.RateLimits WHERE Bucket IN (@P1, @P2, @P3)",
        &[
            &format!("workouts:{}", a.id),
            &format!("imports:{}", a.id),
            &format!("billing:{}", a.id),
        ],
    )
    .await
    .unwrap();
    assert_eq!(by_id, 0, "nor their workout, import or billing counts");
    assert_eq!(
        api.login(&a.email, PASSWORD, &new_ip(), false)
            .await
            .status(),
        StatusCode::UNAUTHORIZED
    );
    let own = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Exercises WHERE OwnerUserId = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    assert_eq!(own, 0, "their own exercises went too");
    // Row-level security hides water from an untagged connection, so this one is tagged as them
    set_user(&mut db, a.id).await.unwrap();
    let water = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.WaterIntake WHERE UserId = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    assert_eq!(water, 0, "their water went too");
    let drafts = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.WorkoutDrafts WHERE UserId = @P1",
        &[&a.id],
    )
    .await
    .unwrap();
    assert_eq!(drafts, 0, "and the workout in progress");
}

// Importing an export brings back a log from years ago: food, weigh-ins, water and measurements
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_log_from_years_ago_can_be_put_back() {
    let api = api().await;
    let a = api.member().await;
    let day = Day::today().plus(-3 * 365).to_string();
    let soup = json!({ "name": "Soup", "kcal": 200, "proteinG": 8.0, "carbsG": 20.0, "fatG": 6.0 });
    for (method, path, body) in [
        (
            Method::POST,
            "/me/food/many",
            json!({ "date": day, "meal": "lunch", "foods": [soup] }),
        ),
        (
            Method::PUT,
            "/me/weights",
            json!({ "date": day, "kg": 80.0 }),
        ),
        (Method::PUT, "/me/water", json!({ "date": day, "ml": 500 })),
        (
            Method::PUT,
            "/me/measurements",
            json!({ "date": day, "part": "waist", "cm": 80.0 }),
        ),
    ] {
        let (status, text) = api.by(&a, method, path, Some(body)).await;
        assert!(status.is_success(), "{path}: {status} {text}");
    }
    let (_, export) = api.by(&a, Method::GET, "/me/export", None).await;
    for kind in ["food", "bodyWeights", "water", "measurements"] {
        assert_eq!(export[kind][0]["date"], json!(day), "{kind}");
    }
}

// A day takes 100 foods, however they're sent, and a list that doesn't all fit adds none of itself
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_day_takes_100_foods_and_no_more() {
    let api = api().await;
    let a = api.member().await;
    let today = Day::today();
    let yesterday = today.plus(-1);
    let oats =
        json!({ "name": "Oats", "kcal": 300, "proteinG": 10.0, "carbsG": 50.0, "fatG": 5.0 });
    let many = async |n: usize| {
        let foods = vec![oats.clone(); n];
        let body = json!({ "date": today, "meal": "lunch", "foods": foods });
        api.by(&a, Method::POST, "/me/food/many", Some(body))
            .await
            .0
    };
    let one = async |date: Day| {
        let body = json!({ "date": date, "meal": "lunch", "name": "Oats", "kcal": 300 });
        api.by(&a, Method::POST, "/me/food", Some(body)).await.0
    };
    for n in [30, 30, 30, 9] {
        assert_eq!(many(n).await, StatusCode::CREATED);
    }
    assert_eq!(many(2).await, StatusCode::BAD_REQUEST, "99 and 2 more");
    assert_eq!(one(today).await, StatusCode::CREATED, "the 100th");
    assert_eq!(one(today).await, StatusCode::BAD_REQUEST, "the 101st");
    assert_eq!(
        many(1).await,
        StatusCode::BAD_REQUEST,
        "the 101st, as a list"
    );
    assert_eq!(one(yesterday).await, StatusCode::CREATED, "another day");
}

// One food, then two at once: each comes back on its day, in its meal, with its own numbers
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn logged_foods_come_back_as_they_were_sent() {
    let api = api().await;
    let a = api.member().await;
    let today = Day::today().to_string();
    let oats =
        json!({ "name": "Oats", "kcal": 300, "proteinG": 10.0, "carbsG": 50.0, "fatG": 5.0 });
    let eggs = json!({ "name": "Eggs", "kcal": 140, "proteinG": 12.0, "carbsG": 1.0, "fatG": 9.5 });
    let rice = json!({ "name": "Rice", "kcal": 200, "proteinG": 4.0, "carbsG": 44.0, "fatG": 0.5 });
    let with = |food: &Value, meal: &str| {
        let mut f = food.clone();
        f["meal"] = json!(meal);
        f
    };

    let mut one = with(&oats, "breakfast");
    one["date"] = json!(today);
    let (status, text) = api.by(&a, Method::POST, "/me/food", Some(one)).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    let many = json!({ "date": today, "meal": "dinner", "foods": [eggs, rice] });
    let (status, text) = api.by(&a, Method::POST, "/me/food/many", Some(many)).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");

    let (status, mut list) = api
        .by(&a, Method::GET, &format!("/me/food?date={today}"), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{list}");
    let at = format!("/me/food/{}", list[0]["id"]);
    for entry in list.as_array_mut().unwrap() {
        entry.as_object_mut().unwrap().remove("id");
    }
    assert_eq!(
        list,
        json!([
            with(&oats, "breakfast"),
            with(&eggs, "dinner"),
            with(&rice, "dinner")
        ])
    );

    // Only its own member can change or delete an entry; to anyone else it isn't there
    let mut edit = with(&eggs, "breakfast");
    edit["date"] = json!(today);
    let b = api.member().await;
    let (status, _) = api.by(&b, Method::PUT, &at, Some(edit.clone())).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = api.by(&b, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, text) = api.by(&a, Method::PUT, &at, Some(edit)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (status, _) = api.by(&a, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (status, _) = api.by(&a, Method::DELETE, &at, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "already gone");
}

// Recent foods for one meal are only that meal's; with no meal, every meal's
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn recent_foods_can_be_one_meals() {
    let api = api().await;
    let a = api.member().await;
    let today = Day::today().to_string();
    for (name, meal) in [("Oats", "breakfast"), ("Rice", "dinner")] {
        let food = json!({ "date": today, "meal": meal, "name": name, "kcal": 300 });
        let (status, text) = api.by(&a, Method::POST, "/me/food", Some(food)).await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    }
    let names = |list: &Value| -> Vec<String> {
        let list = list.as_array().unwrap();
        list.iter()
            .map(|f| f["name"].as_str().unwrap().into())
            .collect()
    };
    let (_, list) = api
        .by(&a, Method::GET, "/me/food/recent?meal=breakfast", None)
        .await;
    assert_eq!(names(&list), ["Oats"]);
    let (_, list) = api.by(&a, Method::GET, "/me/food/recent", None).await;
    assert_eq!(names(&list), ["Rice", "Oats"]);
    let (status, _) = api
        .by(&a, Method::GET, "/me/food/recent?meal=brunch", None)
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// A food logged with no signal is sent again until the phone hears back: it's stored once.
// Another member's food with the same clientId is their own
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_food_sent_twice_is_stored_once() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let today = Day::today().to_string();
    let food = json!({ "date": today, "meal": "lunch", "name": "Oats", "kcal": 300,
        "clientId": client_id() });
    for (who, status) in [
        (&a, StatusCode::CREATED),
        (&a, StatusCode::OK),
        (&b, StatusCode::CREATED),
    ] {
        let (got, text) = api
            .by(who, Method::POST, "/me/food", Some(food.clone()))
            .await;
        assert_eq!(got, status, "{text}");
    }
    let day = format!("/me/food?date={today}");
    for who in [&a, &b] {
        let (_, list) = api.by(who, Method::GET, &day, None).await;
        assert_eq!(list.as_array().unwrap().len(), 1, "{list}");
    }
}

// The outbox and a tap can send one food in the same instant: one is stored, and neither copy is
// answered with a 500 (the unique index on ClientId catches the second; it's already stored)
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_food_sent_twice_at_once_is_stored_once_without_an_error() {
    let api = api().await;
    let a = api.member().await;
    let today = Day::today().to_string();
    let food = json!({ "date": today, "meal": "lunch", "name": "Oats", "kcal": 300,
        "clientId": client_id() });
    let send = || api.by(&a, Method::POST, "/me/food", Some(food.clone()));
    let answers = tokio::join!(send(), send(), send(), send(), send(), send());
    let statuses = [
        answers.0.0,
        answers.1.0,
        answers.2.0,
        answers.3.0,
        answers.4.0,
        answers.5.0,
    ];
    assert!(
        statuses
            .iter()
            .all(|s| *s == StatusCode::CREATED || *s == StatusCode::OK),
        "{statuses:?}"
    );
    let (_, list) = api
        .by(&a, Method::GET, &format!("/me/food?date={today}"), None)
        .await;
    assert_eq!(list.as_array().unwrap().len(), 1, "{list}");
}

// A delete that cascades (ON DELETE CASCADE) finds the child rows through an index on their link
// column. Without one it reads and locks the whole child table: two members deleting their accounts
// at once deadlocked on RoutineExercises.ExerciseId that way
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn every_cascading_delete_has_an_index_to_find_its_rows() {
    let api = api().await;
    let mut db = connect(&api.state).await.unwrap();
    let unindexed: Vec<String> = all_rows(
        &mut db,
        "SELECT CONCAT(OBJECT_NAME(c.parent_object_id), '.', COL_NAME(c.parent_object_id, c.parent_column_id))
         FROM sys.foreign_keys f
         JOIN sys.foreign_key_columns c ON c.constraint_object_id = f.object_id
         WHERE f.delete_referential_action = 1
           AND NOT EXISTS (SELECT 1 FROM sys.index_columns i
                           WHERE i.object_id = c.parent_object_id
                             AND i.column_id = c.parent_column_id AND i.key_ordinal = 1)",
        &[],
    )
    .await
    .unwrap()
    .iter()
    .filter_map(|r| r.get::<&str, _>(0).map(String::from))
    .collect();
    assert_eq!(unindexed, Vec::<String>::new());
    // gym_app sees the keys (it has rights on those tables), so an empty list means none, not hidden
    let seen = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM sys.foreign_keys WHERE delete_referential_action = 1",
        &[],
    )
    .await
    .unwrap();
    assert!(seen >= 6, "saw only {seen} cascading keys");
}

// Account > Help emails support, and a reply goes to the member. A blank message, a 4th in the hour
// or one without signing in isn't sent
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_can_write_to_support_a_few_times_an_hour() {
    let api = api().await;
    let m = api.member().await;
    let write = |message: &'static str| {
        api.by(
            &m,
            Method::POST,
            "/account/support",
            Some(json!({ "message": message })),
        )
    };
    let (status, _) = write("  ").await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "blank");
    let (status, text) = write(" The timer stops when my phone locks. ").await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    assert!(
        api.mailed(
            "support@test.invalid",
            "The timer stops when my phone locks."
        )
        .await
    );
    let mail = api
        .mail
        .lock()
        .unwrap()
        .iter()
        .find(|m| m.contains("The timer stops"))
        .unwrap()
        .clone();
    assert!(
        mail.lines()
            .any(|l| l.starts_with("Reply-To:") && l.contains(&m.email)),
        "{mail}"
    );
    for _ in 0..2 {
        assert_eq!(write("Still stuck.").await.0, StatusCode::NO_CONTENT);
    }
    assert_eq!(
        write("Hello?").await.0,
        StatusCode::TOO_MANY_REQUESTS,
        "a 4th in the hour"
    );
    let anyone = json!({ "message": "Hello" });
    let (status, _) = api
        .call(Method::POST, "/account/support", None, &m.ip, Some(anyone))
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

// Support mail the mail server turns away is a server error, not "sent", so the app keeps the message
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_support_message_that_cant_be_mailed_isnt_reported_as_sent() {
    let api = api().await;
    let m = api.member().await;
    let message = json!({ "message": "Refuse this one." });
    let (status, text) = api
        .by(&m, Method::POST, "/account/support", Some(message))
        .await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{text}");
}

// Mail anyone can ask for is capped per address and per asker. A stranger asking for a member's
// reset links over and over spends only their own share: the member's own request still sends one
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_stranger_cant_use_up_a_members_reset_emails() {
    let api = api().await;
    let (_, email, ip) = api.signed_up().await;
    let forgot = async |from: &str| {
        let body = json!({ "email": email });
        api.call(Method::POST, "/auth/forgot", None, from, Some(body))
            .await
            .0
    };
    let stranger = new_ip();
    for _ in 0..4 {
        assert_eq!(forgot(&stranger).await, StatusCode::OK);
    }
    let reset = "Reset your Repnetic password";
    assert!(api.mailed_times(&email, reset, 3).await, "the stranger's 3");
    assert_eq!(forgot(&ip).await, StatusCode::OK);
    assert!(
        api.mailed_times(&email, reset, 4).await,
        "the member's own request still sends a link"
    );
    // Waits its 5 s for a 5th
    assert!(
        !api.mailed_times(&email, reset, 5).await,
        "the stranger's 4th sent nothing"
    );
}

// A member's own exercises are theirs alone: no row-level security on Exercises, so this is the check
// that the owner condition in every query (exercises.rs, check_exercises) is there
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn one_member_cannot_see_or_change_anothers_own_exercise() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Private press").await;
    let (_, list) = api.by(&b, Method::GET, "/exercises", None).await;
    assert!(
        !list.as_array().unwrap().iter().any(|e| e["id"] == press),
        "B's list doesn't show it"
    );
    let edit =
        json!({ "name": "Taken press", "primaryMuscles": ["chest"], "secondaryMuscles": [] });
    let path = format!("/me/exercises/{press}");
    let (status, _) = api.by(&b, Method::PUT, &path, Some(edit)).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "B can't rename it");
    let (status, _) = api.by(&b, Method::DELETE, &path, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "B can't delete it");
    let (status, _) = api
        .by(
            &b,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "B can't log it");
    let (_, list) = api.by(&a, Method::GET, "/exercises", None).await;
    assert!(
        list.as_array()
            .unwrap()
            .iter()
            .any(|e| e["id"] == press && e["name"] == "Private press"),
        "A's is untouched"
    );
}

// The database's own check, under the API's WHERE clauses: a connection tagged as one member sees
// none of another's workouts, and one tagged as nobody sees none at all
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn row_level_security_hides_other_members_workouts() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Security press").await;
    let (status, _) = api
        .by(
            &a,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), press)),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);

    let sql = "SELECT COUNT(*) FROM dbo.Workouts WHERE UserId = @P1";
    let mut as_a = connect(&api.state).await.unwrap();
    set_user(&mut as_a, a.id).await.unwrap();
    assert_eq!(count_rows(&mut as_a, sql, &[&a.id]).await.unwrap(), 1);
    let mut as_b = connect(&api.state).await.unwrap();
    set_user(&mut as_b, b.id).await.unwrap();
    assert_eq!(count_rows(&mut as_b, sql, &[&a.id]).await.unwrap(), 0);
    let mut untagged = connect(&api.state).await.unwrap();
    assert_eq!(count_rows(&mut untagged, sql, &[&a.id]).await.unwrap(), 0);
}

// Waits until a connection just given back is wiped and idle again, or closed for good
async fn given_back(api: &Api) -> usize {
    for _ in 0..60 {
        if !api.state.idle.lock().unwrap().is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    api.state.idle.lock().unwrap().len()
}

async fn session_of(db: &mut crate::state::Db) -> i32 {
    count_rows(db, "SELECT CAST(@@SPID AS INT)", &[])
        .await
        .unwrap()
}

// Connections are used again by other members. Whatever a's request left on one, b finds none of it: not
// a's rows, not a save a never finished, not the answer to a question a didn't wait for
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_used_connection_shows_nothing_of_the_member_before() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let press = api.own_exercise(&a, "Secret press").await;
    let routine =
        json!({ "name": "Only for a", "exercises": [{ "exerciseId": press, "sets": 3 }] });
    let (status, text) = api.by(&a, Method::POST, "/routines", Some(routine)).await;
    assert_eq!(status, StatusCode::CREATED, "{text}");

    let of_a = "SELECT COUNT(*) FROM dbo.Routines WHERE UserId = @P1";
    let second = std::time::Duration::from_secs(1);
    for left in ["failed", "cut off", "half read"] {
        // The only connection there is, so b gets the one a used
        while !api.state.idle.lock().unwrap().is_empty() {
            api.state.idle.lock().unwrap().clear();
            tokio::time::sleep(second / 10).await;
        }
        let mut db = connect(&api.state).await.unwrap();
        let session = session_of(&mut db).await;
        set_user(&mut db, a.id).await.unwrap();
        assert_eq!(count_rows(&mut db, of_a, &[&a.id]).await.unwrap(), 1);
        batch(&mut db, "BEGIN TRANSACTION").await.unwrap();
        db.execute(
            "INSERT INTO dbo.Routines (UserId, Name) VALUES (@P1, N'Unfinished')",
            &[&a.id],
        )
        .await
        .unwrap();
        match left {
            "failed" => {
                batch(&mut db, "SELECT 1 / 0").await.unwrap_err();
            }
            "cut off" => {
                let slow = "WAITFOR DELAY '00:00:00.5'; SELECT Id, Name FROM dbo.Routines";
                let asked = all_rows(&mut db, slow, &[]);
                tokio::time::timeout(second / 10, asked)
                    .await
                    .expect_err("still waiting for its answer");
            }
            _ => {
                let many = "SELECT TOP 20000 r.Id, r.Name FROM dbo.Routines r, sys.all_columns, sys.objects";
                drop(db.query(many, &[]).await.unwrap());
            }
        }
        drop(db);
        assert_eq!(given_back(&api).await, 1, "{left}: kept for the next one");

        let mut db = connect(&api.state).await.unwrap();
        assert_eq!(session_of(&mut db).await, session, "{left}: the same one");
        assert_eq!(
            count_rows(&mut db, of_a, &[&a.id]).await.unwrap(),
            0,
            "{left}: nobody's tag is on it"
        );
        set_user(&mut db, b.id).await.unwrap();
        assert_eq!(
            count_rows(&mut db, of_a, &[&a.id]).await.unwrap(),
            0,
            "{left}: b sees none of a's"
        );
        set_user(&mut db, a.id)
            .await
            .expect_err("one member for as long as it's lent");
        drop(db);
        let mut db = connect(&api.state).await.unwrap();
        set_user(&mut db, a.id).await.unwrap();
        assert_eq!(
            count_rows(&mut db, of_a, &[&a.id]).await.unwrap(),
            1,
            "{left}: a's unfinished save was undone"
        );
    }
}

// Four members asking at the same moment, many of them giving up before the answer: every answer that
// does come is the asker's own
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn members_sharing_connections_only_get_their_own_rows() {
    let api = api().await;
    let mut members = Vec::new();
    for _ in 0..4 {
        let m = api.member().await;
        let food = json!({ "date": "2026-12-01", "meal": "lunch", "name": m.email, "kcal": 100 });
        for _ in 0..20 {
            let (status, text) = api
                .by(&m, Method::POST, "/me/food", Some(food.clone()))
                .await;
            assert_eq!(status, StatusCode::CREATED, "{text}");
        }
        members.push(m);
    }
    let ask = async |n: usize| {
        let m = &members[n % members.len()];
        let list = api.by(m, Method::GET, "/me/food?date=2026-12-01", None);
        // 0 to 19 ms for two in three of them
        let patience = if n.is_multiple_of(3) {
            10_000
        } else {
            (n * 7 % 20) as u64
        };
        let waited = tokio::time::timeout(std::time::Duration::from_millis(patience), list).await;
        let Ok((status, got)) = waited else {
            return false;
        };
        assert_eq!(status, StatusCode::OK, "{got}");
        let names: Vec<&str> = (got.as_array().unwrap().iter())
            .map(|f| f["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, vec![m.email.as_str(); 20], "someone else's food");
        true
    };
    let (mut answered, mut gave_up) = (0, 0);
    for n in (0..480).step_by(8) {
        let asked = tokio::join!(
            ask(n),
            ask(n + 1),
            ask(n + 2),
            ask(n + 3),
            ask(n + 4),
            ask(n + 5),
            ask(n + 6),
            ask(n + 7)
        );
        for got_it in <[bool; 8]>::from(asked) {
            if got_it {
                answered += 1;
            } else {
                gave_up += 1;
            }
        }
    }
    assert!(
        answered >= 160 && gave_up >= 20,
        "{answered} answered, {gave_up} gave up"
    );
}

// The database restarted while the connections were idle: the next request opens a new one instead of
// failing. A connection through `gate` ends when the gate shuts, as they all do in a restart
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn connections_lost_while_idle_are_replaced() {
    let gate = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = gate.local_addr().unwrap().port();
    let database = crate::db_config().get_addr();
    let (restart, _) = tokio::sync::broadcast::channel::<()>(1);
    let restarted = restart.clone();
    tokio::spawn(async move {
        loop {
            let (mut app, _) = gate.accept().await.unwrap();
            let mut db = tokio::net::TcpStream::connect(&database).await.unwrap();
            let mut restarted = restarted.subscribe();
            tokio::spawn(async move {
                tokio::select! {
                    _ = tokio::io::copy_bidirectional(&mut app, &mut db) => {}
                    _ = restarted.recv() => {}
                }
            });
        }
    });
    let api = api_with(|state| state.db_config.port(port)).await;
    let m = api.member().await;
    given_back(&api).await;
    let before = [
        connect(&api.state).await.unwrap(),
        connect(&api.state).await.unwrap(),
    ];
    drop(before);
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(api.state.idle.lock().unwrap().len() >= 2);
    restart.send(()).unwrap();
    for _ in 0..3 {
        let (status, text) = api.by(&m, Method::GET, "/account", None).await;
        assert_eq!(status, StatusCode::OK, "{text}");
    }
}

// The hourly clean-up deletes sign-in records past 13 months, as gym_app may only through the
// procedure; newer ones and workout records stay
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn sign_in_records_past_13_months_are_pruned() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute("DELETE FROM dbo.Events WHERE UserId = @P1", &[&m.id])
        .await
        .expect_err("gym_app can't delete them itself");
    for (kind, months) in [
        ("login", 14),
        ("login_failed", 14),
        ("login", 12),
        ("workout", 14),
    ] {
        db.execute(
            "INSERT INTO dbo.Events (UserId, Kind, At)
             VALUES (@P1, @P2, DATEADD(MONTH, -@P3, SYSUTCDATETIME()))",
            &[&m.id, &kind, &months],
        )
        .await
        .unwrap();
    }
    batch(&mut db, "EXEC dbo.PruneEvents").await.unwrap();
    let left = all_rows(
        &mut db,
        "SELECT Kind FROM dbo.Events
         WHERE UserId = @P1 AND At < DATEADD(MONTH, -11, SYSUTCDATETIME()) ORDER BY Kind",
        &[&m.id],
    )
    .await
    .unwrap();
    let kinds: Vec<&str> = left.iter().map(|r| r.get::<&str, _>(0).unwrap()).collect();
    assert_eq!(
        kinds,
        ["login", "workout"],
        "the 12-month login and the workout"
    );

    // Away for over 13 months: the latest login stays, or Admin would say "Never logged in"
    let (away, _, _) = api.signed_up().await; // not logged in, so no login of today's
    for months in [20, 15] {
        db.execute(
            "INSERT INTO dbo.Events (UserId, Kind, At)
             VALUES (@P1, 'login', DATEADD(MONTH, -@P2, SYSUTCDATETIME()))",
            &[&away, &months],
        )
        .await
        .unwrap();
    }
    batch(&mut db, "EXEC dbo.PruneEvents").await.unwrap();
    let left = all_rows(
        &mut db,
        "SELECT DATEDIFF(MONTH, At, SYSUTCDATETIME()) FROM dbo.Events
         WHERE UserId = @P1 AND Kind = 'login'",
        &[&away],
    )
    .await
    .unwrap();
    let ages: Vec<i32> = left.iter().map(|r| r.get(0).unwrap()).collect();
    assert_eq!(ages, [15], "only the latest");
}

// The export reads every set in one query: each workout in it must be exactly what opening that
// workout shows, with its own exercises and sets, and nobody else's
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_export_has_each_workout_as_opening_it_shows() {
    let api = api().await;
    let (m, other) = (api.member().await, api.member().await);
    let press = api.own_exercise(&m, "Export press").await;
    let row = api.own_exercise(&m, "Export row").await;
    let theirs = api.own_exercise(&other, "Their press").await;
    let (_, _) = api
        .by(
            &other,
            Method::POST,
            "/workouts",
            Some(workout(&client_id(), theirs)),
        )
        .await;
    let mut ids = Vec::new();
    for (ex, n) in [(press, 1), (row, 3)] {
        let mut body = workout(&client_id(), ex);
        body["exercises"] = json!([
            { "exerciseId": ex, "notes": "First", "sets": (0..n).map(|r| json!({ "weightKg": 40.0, "reps": 5 + r })).collect::<Vec<_>>() },
            { "exerciseId": press, "sets": [{ "weightKg": 60.0, "reps": 3, "side": "L" }] }
        ]);
        let (status, saved) = api.by(&m, Method::POST, "/workouts", Some(body)).await;
        assert_eq!(status, StatusCode::CREATED, "{saved}");
        ids.push(saved["id"].clone());
    }
    let (status, export) = api.by(&m, Method::GET, "/me/export", None).await;
    assert_eq!(status, StatusCode::OK);
    let exported = export["workouts"].as_array().unwrap();
    assert_eq!(exported.len(), 2, "only theirs: {export}");
    for (i, id) in ids.iter().enumerate() {
        let (_, opened) = api
            .by(&m, Method::GET, &format!("/workouts/{id}"), None)
            .await;
        assert_eq!(exported[i], opened, "workout {i}");
    }
}

// Each takes up to 65 MB while it's built, so only a few at once: the rest wait, and then get theirs
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_export_waits_its_turn() {
    let api = api().await;
    let m = api.member().await;
    let busy = EXPORTS.acquire_many(2).await.unwrap();
    let export = api.by(&m, Method::GET, "/me/export", None);
    tokio::pin!(export);
    let early = tokio::time::timeout(std::time::Duration::from_millis(500), &mut export).await;
    assert!(early.is_err(), "both places are taken");
    drop(busy);
    assert_eq!(export.await.0, StatusCode::OK);
}

// Pages, or a member with thousands of workouts would make one export build every set of every one in
// memory. An app from before pages asks for none and gets the newest
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_export_has_everything_200_workouts_a_page() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, m.id).await.unwrap();
    // 201 workouts; "Bulk n" began n minutes ago, so "Bulk 1" is the newest
    db.execute(
        "INSERT INTO dbo.Workouts (UserId, [Date], Name)
         SELECT @P1, DATEADD(minute, -n, SYSUTCDATETIME()), CONCAT(N'Bulk ', n)
         FROM (SELECT a.d * 100 + b.d * 10 + c.d + 1 AS n
               FROM (VALUES (0), (1), (2)) a(d),
                    (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) b(d),
                    (VALUES (0), (1), (2), (3), (4), (5), (6), (7), (8), (9)) c(d)) t
         WHERE n <= 201",
        &[&m.id],
    )
    .await
    .unwrap();
    let (status, export) = api.by(&m, Method::GET, "/me/export", None).await;
    assert_eq!(status, StatusCode::OK);
    let names: Vec<&str> = export["workouts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|w| w["name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 200);
    assert_eq!((names[0], names[199]), ("Bulk 200", "Bulk 1"));
    assert_eq!(export["more"], true);

    // Food from years ago is in it too, on a page of its own once there are over 5,000
    db.execute(
        "INSERT INTO dbo.FoodEntries (UserId, [Date], Meal, Name, Kcal, ProteinG, CarbsG, FatG)
         SELECT TOP 5001 @P1, DATEADD(DAY, -(ROW_NUMBER() OVER (ORDER BY (SELECT 1))) / 3, '2026-01-01'),
                'lunch', N'Rice', 200, 4, 44, 0
         FROM sys.all_columns a CROSS JOIN sys.all_columns b",
        &[&m.id],
    )
    .await
    .unwrap();
    let page = async |n: i32| {
        api.by(&m, Method::GET, &format!("/me/export?page={n}"), None)
            .await
    };
    let foods = |p: &Value| p["food"].as_array().unwrap().len();
    let (_, first) = page(0).await;
    let (_, second) = page(1).await;
    assert_eq!((foods(&first), foods(&second)), (5000, 1));
    assert!(first["food"][0]["date"].as_str() < first["food"][4999]["date"].as_str());
    assert_eq!(second["workouts"][0]["name"], "Bulk 201");
    assert_eq!(second["more"], false);
    // Counted only when asked: an app from before it takes everything but `more` for a list
    assert!(first.get("pages").is_none());
    let (_, counted) = api
        .by(&m, Method::GET, "/me/export?page=0&count=true", None)
        .await;
    assert_eq!(counted["pages"], 2);
    assert_eq!(page(-1).await.0, StatusCode::BAD_REQUEST);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn logging_out_ends_every_session_and_the_stay_logged_in_cookie() {
    let api = api().await;
    let a = api.member().await;
    let res = api.login(&a.email, PASSWORD, &a.ip, true).await;
    let set = res.headers()["set-cookie"].to_str().unwrap().to_string();
    let cookie = set.split(';').next().unwrap().to_string(); // "refresh=eyJ…"
    let second: Value = res.json().await.unwrap();
    let refresh = || async {
        api.http
            .post(format!("{}/auth/refresh", api.base))
            .header("cookie", &cookie)
            .send()
            .await
            .unwrap()
            .status()
    };
    assert_eq!(refresh().await, StatusCode::OK);

    assert_eq!(
        api.by(&a, Method::POST, "/auth/logout", None).await.0,
        StatusCode::OK
    );
    let second_token = second["accessToken"].as_str().unwrap();
    let (status, _) = api
        .call(Method::GET, "/account", Some(second_token), &a.ip, None)
        .await;
    assert_eq!(
        status,
        StatusCode::UNAUTHORIZED,
        "the other session ended too"
    );
    assert_eq!(
        refresh().await,
        StatusCode::UNAUTHORIZED,
        "and the cookie with it"
    );

    // Logging in without "Stay logged in" clears any cookie left on the browser
    let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
    assert_eq!(res.headers()["set-cookie"], CLEAR_REFRESH);
}

// 10 tries at one account from one address, then one every 90 s: past that even the right password
// is refused there, while the member on another address still gets in
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn wrong_passwords_lock_that_address_out_of_the_account() {
    let api = api().await;
    let a = api.member().await;
    for _ in 0..10 {
        let status = api
            .login(&a.email, "wrong-Password-guess-1", &a.ip, false)
            .await
            .status();
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let locked = api.login(&a.email, PASSWORD, &a.ip, false).await.status();
    assert_eq!(
        locked,
        StatusCode::UNAUTHORIZED,
        "the right password, from the locked address"
    );
    let elsewhere = api
        .login(&a.email, PASSWORD, &new_ip(), false)
        .await
        .status();
    assert_eq!(elsewhere, StatusCode::OK);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_google_sign_in_makes_an_account_that_only_that_google_account_can_delete() {
    let api = api().await;
    let (subject, email) = (
        format!("g-{}", unique()),
        format!("g-{}@test.invalid", unique()),
    );
    let m = api.google_member(&subject, &email).await;
    let (_, me) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(me["hasPassword"], false, "{me}");
    assert_eq!(me["logins"], json!(["google"]), "{me}");
    assert_eq!(me["firstName"], "Gina", "{me}");
    // Signing in again finds the same member
    assert_eq!(api.google_member(&subject, &email).await.id, m.id);

    // No password opens it, not even the one behind the stand-in hash the check runs against,
    // and a token made for another app is refused
    for password in [PASSWORD, "not-a-real-password"] {
        let res = api.login(&email, password, &m.ip, false).await;
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{password}");
    }
    let other_app = id_token(
        "https://accounts.google.com",
        "someone-elses-app",
        &subject,
        json!({ "email": email, "email_verified": true }),
    );
    let (status, _) = api
        .social(&m.ip, json!({ "provider": "google", "idToken": other_app }))
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // Deleting needs a fresh sign-in with the linked Google account, not a password or another person's
    let erase = |body: Value| api.by(&m, Method::DELETE, "/auth/erase", Some(body));
    let (status, text) = erase(json!({ "password": PASSWORD })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{text}");
    let stranger = google_token("someone-else", "else@test.invalid", true);
    let (status, text) = erase(json!({ "provider": "google", "idToken": stranger })).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{text}");
    let fresh = google_token(&subject, &email, true);
    let (status, text) = erase(json!({ "provider": "google", "idToken": fresh })).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(api.user_id(&email).await, None);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn google_links_to_the_member_with_that_email_once_their_password_is_given() {
    let api = api().await;
    // A confirmed member with a password: Google is added only with that password, so a password
    // someone else chose (they signed up with this address, its owner confirmed by mistake) can't
    // go on working beside the owner's Google
    let (id, email, ip) = api.signed_up().await;
    let subject = format!("g-{}", unique());
    let sign_in = |password: Option<&str>| {
        let mut body =
            json!({ "provider": "google", "idToken": google_token(&subject, &email, true) });
        if let Some(p) = password {
            body["password"] = json!(p);
        }
        api.social(&ip, body)
    };
    let (status, text) = sign_in(None).await;
    assert_eq!(status, StatusCode::CONFLICT, "{text}");
    let (status, text) = sign_in(Some("wrong-Password-guess-1")).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED, "{text}");
    let (status, text) = sign_in(None).await;
    assert_eq!(status, StatusCode::CONFLICT, "still not linked: {text}");
    let (status, body) = sign_in(Some(PASSWORD)).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    // Linked now, so later sign-ins need no password
    let m = api.google_member(&subject, &email).await;
    assert_eq!(m.id, id);
    // A new way into their account, so its owner is told
    assert!(
        api.mailed(&email, "Sign in with Google was added to your account.")
            .await
    );
    assert_eq!(
        api.login(&email, PASSWORD, &ip, false).await.status(),
        StatusCode::OK
    );
    let (_, me) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(
        (me["hasPassword"].clone(), me["logins"].clone()),
        (json!(true), json!(["google"]))
    );

    // Someone signed up with this address but never confirmed it. When its owner signs in with
    // Google, the stranger's password stops working, and the date of birth they gave never reaches
    // the owner's profile, even if the stranger's confirm link is opened later
    let ip = new_ip();
    let email = format!("claimed-{}@test.invalid", unique());
    let body = json!({ "firstName": "Not", "lastName": "Owner", "email": email, "password": PASSWORD, "birthDate": "1990-05-17" });
    let (status, _) = api
        .call(Method::POST, "/auth/register", None, &ip, Some(body))
        .await;
    assert_eq!(status, StatusCode::OK);
    let owner = api.google_member(&format!("g-{}", unique()), &email).await;
    assert_eq!(Some(owner.id), api.user_id(&email).await);
    assert_eq!(
        api.login(&email, PASSWORD, &ip, false).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let link = make_verify_token(owner.id, &api.state.jwt_secret).unwrap();
    api.call(
        Method::POST,
        "/auth/verify",
        None,
        &ip,
        Some(json!({ "token": link })),
    )
    .await;
    let (_, health) = api.by(&owner, Method::GET, "/me/health", None).await;
    assert_eq!(health["birthDate"], Value::Null, "{health}");

    // Google not vouching for the email: no account is made or linked
    let email = format!("unvouched-{}@test.invalid", unique());
    let token = google_token(&format!("g-{}", unique()), &email, false);
    let (status, _) = api
        .social(&ip, json!({ "provider": "google", "idToken": token }))
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(api.user_id(&email).await, None);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn signing_in_with_google_still_asks_for_the_2fa_code_and_can_reactivate() {
    let api = api().await;
    let m = api.member().await;
    api.turn_on_2fa(&m).await;
    let token = google_token(&format!("g-{}", unique()), &m.email, true);
    // Their password links Google; the 2FA code is still asked for
    let (status, body) = api
        .social(
            &m.ip,
            json!({ "provider": "google", "idToken": token, "password": PASSWORD }),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(
        body["challenge"].is_string() && body["accessToken"].is_null(),
        "{body}"
    );
    // The code from their authenticator app finishes it, as after a password
    let mut db = connect(&api.state).await.unwrap();
    let sealed = one_row(
        &mut db,
        "SELECT TotpSecret FROM dbo.Users WHERE Id = @P1",
        &[&m.id],
    )
    .await
    .unwrap()
    .and_then(|r| r.get::<&str, _>(0).map(String::from))
    .unwrap();
    let code = make_totp(
        open_secret(&api.state.totp_key, m.id, &sealed).unwrap(),
        &m.email,
    )
    .unwrap()
    .generate_current()
    .to_string();
    let verify = json!({ "challenge": body["challenge"], "code": code });
    let (status, signed_in) = api
        .call(Method::POST, "/auth/2fa/verify", None, &m.ip, Some(verify))
        .await;
    assert_eq!(status, StatusCode::OK, "{signed_in}");
    assert!(signed_in["accessToken"].is_string(), "{signed_in}");

    // Deactivated with a Google confirmation, then switched back on by signing in again
    let (subject, email) = (
        format!("g-{}", unique()),
        format!("g-{}@test.invalid", unique()),
    );
    let g = api.google_member(&subject, &email).await;
    let proof = json!({ "provider": "google", "idToken": google_token(&subject, &email, true) });
    let (status, text) = api
        .by(&g, Method::DELETE, "/auth/delete", Some(proof.clone()))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let sign_in = json!({ "provider": "google", "idToken": proof["idToken"] });
    let (status, _) = api.social(&g.ip, sign_in.clone()).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let mut again = sign_in;
    again["reactivate"] = json!(true);
    let (status, body) = api.social(&g.ip, again).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["accessToken"].is_string());
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn apple_swaps_the_code_once_and_revokes_the_sign_in_when_the_account_is_deleted() {
    let api = api().await;
    let calls_to = |path: &str| -> Vec<HashMap<String, String>> {
        let calls = api.apple_calls.lock().unwrap();
        calls
            .iter()
            .filter(|(p, _)| *p == path)
            .map(|(_, f)| f.clone())
            .collect()
    };
    let n = unique();
    let (subject, email) = (format!("a-{n}"), format!("a-{n}@test.invalid"));
    let ip = new_ip();
    let first = json!({
        "provider": "apple",
        "idToken": apple_token(APPLE_APP, &subject, &email),
        "code": format!("code-{n}"),
        "firstName": "Ann",
        "lastName": "Apple",
    });

    // The first sign-in needs Apple's one-time code
    let mut no_code = first.clone();
    no_code["code"] = Value::Null;
    let (status, _) = api.social(&ip, no_code).await;
    assert_eq!(status, StatusCode::BAD_GATEWAY);
    assert_eq!(api.user_id(&email).await, None);

    let (status, body) = api.social(&ip, first).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let swap = calls_to("token")
        .into_iter()
        .find(|f| f["code"] == format!("code-{n}"))
        .unwrap();
    assert_eq!(swap["client_id"], APPLE_APP);
    assert!(
        !swap.contains_key("redirect_uri"),
        "only the website's codes name an address"
    );
    let m = Member {
        id: api.user_id(&email).await.unwrap(),
        email: email.clone(),
        token: body["accessToken"].as_str().unwrap().into(),
        ip: ip.clone(),
    };
    let (_, me) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(
        (me["firstName"].clone(), me["logins"].clone()),
        (json!("Ann"), json!(["apple"]))
    );

    // Apple's token is sealed in the database, so a copy of it alone gives nothing away
    let mut db = connect(&api.state).await.unwrap();
    let row = one_row(
        &mut db,
        "SELECT AppleRefreshToken FROM dbo.UserLogins WHERE UserId = @P1",
        &[&m.id],
    )
    .await
    .unwrap()
    .unwrap();
    let sealed: &str = row.get(0).unwrap();
    assert_eq!(
        open_secret(&api.state.totp_key, m.id, sealed).unwrap(),
        format!("refresh-for-code-{n}").into_bytes()
    );

    // Later sign-ins carry no code and need none
    let later = json!({ "provider": "apple", "idToken": apple_token(APPLE_APP, &subject, &email) });
    assert_eq!(api.social(&ip, later).await.0, StatusCode::OK);

    // On the website the code is swapped with the site's address
    let w = unique();
    let web = json!({
        "provider": "apple",
        "idToken": apple_token(APPLE_WEB, &format!("a-{w}"), &format!("a-{w}@test.invalid")),
        "code": format!("code-{w}"),
    });
    assert_eq!(api.social(&new_ip(), web).await.0, StatusCode::OK);
    let swap = calls_to("token")
        .into_iter()
        .find(|f| f["code"] == format!("code-{w}"))
        .unwrap();
    assert_eq!(
        (swap["client_id"].as_str(), swap["redirect_uri"].as_str()),
        (APPLE_WEB, "http://localhost")
    );

    // From the Android app, with the address Apple posts that app's sign-ins to
    let a = unique();
    let android = json!({
        "provider": "apple",
        "idToken": apple_token(APPLE_WEB, &format!("a-{a}"), &format!("a-{a}@test.invalid")),
        "code": format!("code-{a}"),
        "android": true,
    });
    assert_eq!(api.social(&new_ip(), android).await.0, StatusCode::OK);
    let swap = calls_to("token")
        .into_iter()
        .find(|f| f["code"] == format!("code-{a}"))
        .unwrap();
    assert_eq!(
        swap["redirect_uri"],
        "http://localhost/api/auth/apple/android"
    );

    // Deleting tells Apple, with the token from the swap
    let proof = json!({ "provider": "apple", "idToken": apple_token(APPLE_APP, &subject, &email) });
    let (status, text) = api.by(&m, Method::DELETE, "/auth/erase", Some(proof)).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(api.user_id(&email).await, None);
    let revoked = calls_to("revoke");
    let revoke = revoked
        .iter()
        .find(|f| f["token"] == format!("refresh-for-code-{n}"))
        .unwrap();
    assert_eq!(revoke["client_id"], APPLE_APP);
}

// A member who joined with Google has no password, so their reset links are keyed to an empty hash.
// Their login token must not pass as one (it would set a password and turn 2FA off without a code),
// but an admin's real link for them still works
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_login_token_is_no_reset_link_but_an_admins_link_still_works() {
    let api = api().await;
    let email = format!("g-{}@test.invalid", unique());
    let m = api.google_member(&format!("g-{}", unique()), &email).await;
    let new_password = "fresh-Lantern-orbit-42!";
    let reset = |token: String| {
        let body = json!({ "token": token, "password": new_password });
        api.call(Method::POST, "/auth/reset", None, &m.ip, Some(body))
    };
    let (status, text) = reset(m.token.clone()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{text}");
    assert_eq!(
        api.login(&email, new_password, &m.ip, false).await.status(),
        StatusCode::UNAUTHORIZED,
        "no password was set"
    );
    let link = make_reset_token(m.id, &api.state.jwt_secret, &email, "").unwrap();
    let (status, text) = reset(link).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(
        api.login(&email, new_password, &m.ip, false).await.status(),
        StatusCode::OK
    );
}

// An unknown email spends a login try just as a member's wrong password does, so the two take as
// long as each other and timing can't tell who has an account
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_unknown_email_spends_a_login_try_like_a_member() {
    let api = api().await;
    let email = format!("nobody-{}@test.invalid", unique());
    let res = api.login(&email, PASSWORD, &new_ip(), false).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    let mut db = connect(&api.state).await.unwrap();
    let tries = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.RateLimits WHERE Bucket LIKE @P1",
        &[&format!("login:{email}:%")],
    )
    .await
    .unwrap();
    assert_eq!(tries, 1);
    // Too long to be anyone's (or to fit a bucket): still just a wrong login, not a server error
    let long = format!("{}@test.invalid", "x".repeat(300));
    let res = api.login(&long, PASSWORD, &new_ip(), false).await;
    assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
}

// The billing routes each call Stripe, whose rate limit everyone shares: 5 at once per member
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn one_member_cant_spend_the_apps_stripe_allowance() {
    let api = api().await;
    let a = api.member().await;
    for _ in 0..5 {
        // Never joined, so there's no portal for them, but the try still counts
        let (status, text) = api.by(&a, Method::POST, "/billing/portal", None).await;
        assert_eq!(status, StatusCode::CONFLICT, "{text}");
    }
    let (status, text) = api.by(&a, Method::POST, "/billing/sync", None).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS, "{text}");
    let b = api.member().await;
    let (status, text) = api.by(&b, Method::POST, "/billing/sync", None).await;
    assert_eq!(
        status,
        StatusCode::NO_CONTENT,
        "another member has their own: {text}"
    );
}

// The database only holds sealed 2FA secrets, and a code from one still logs in. A plain one saved
// before sealing is sealed at start-up (seal_old_secrets) and goes on working
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn two_factor_secrets_are_sealed_in_the_database() {
    let api = api().await;
    let a = api.member().await;
    api.turn_on_2fa(&a).await;
    let mut db = connect(&api.state).await.unwrap();
    let stored = async |db: &mut crate::state::Db| -> String {
        one_row(
            db,
            "SELECT TotpSecret FROM dbo.Users WHERE Id = @P1",
            &[&a.id],
        )
        .await
        .unwrap()
        .and_then(|r| r.get::<&str, _>(0).map(String::from))
        .unwrap()
    };
    let sealed = stored(&mut db).await;
    assert_eq!(sealed.len(), 64, "{sealed}");
    let secret = open_secret(&api.state.totp_key, a.id, &sealed).unwrap();
    let totp = make_totp(secret.clone(), &a.email).unwrap();
    let now = Timestamp::now().as_second() as u64;
    let log_in_with = async |code: String| {
        let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
        let body: Value = res.json().await.unwrap();
        let verify = json!({ "challenge": body["challenge"], "code": code });
        api.call(Method::POST, "/auth/2fa/verify", None, &a.ip, Some(verify))
            .await
    };
    let (status, text) = log_in_with(totp.generate(now).to_string()).await;
    assert_eq!(status, StatusCode::OK, "{text}");

    // As a row saved before sealing would hold it
    let plain = totp_rs::Secret::from(secret.clone()).to_base32();
    db.execute(
        "UPDATE dbo.Users SET TotpSecret = @P1 WHERE Id = @P2",
        &[&plain, &a.id],
    )
    .await
    .unwrap();
    assert!(seal_old_secrets(&api.state, &mut db).await.unwrap() >= 1);
    let resealed = stored(&mut db).await;
    assert_eq!(resealed.len(), 64, "{resealed}");
    assert_eq!(
        open_secret(&api.state.totp_key, a.id, &resealed).unwrap(),
        secret
    );
    // The next step's code: the one above can't be used twice
    let (status, text) = log_in_with(totp.generate(now + 30).to_string()).await;
    assert_eq!(status, StatusCode::OK, "{text}");
}

// A 2FA code someone saw over a shoulder is no use once it has logged its owner in, nor is an older one
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_2fa_code_works_only_once() {
    let api = api().await;
    let a = api.member().await;
    api.turn_on_2fa(&a).await;
    let mut db = connect(&api.state).await.unwrap();
    let sealed = one_row(
        &mut db,
        "SELECT TotpSecret FROM dbo.Users WHERE Id = @P1",
        &[&a.id],
    )
    .await
    .unwrap()
    .and_then(|r| r.get::<&str, _>(0).map(String::from))
    .unwrap();
    let secret = open_secret(&api.state.totp_key, a.id, &sealed).unwrap();
    let totp = make_totp(secret, &a.email).unwrap();
    let now = Timestamp::now().as_second() as u64;
    for (code, expected, which) in [
        (totp.generate(now), StatusCode::OK, "a fresh one"),
        (totp.generate(now), StatusCode::BAD_REQUEST, "the same one"),
        (
            totp.generate(now - 30),
            StatusCode::BAD_REQUEST,
            "the one before it",
        ),
    ] {
        let res = api.login(&a.email, PASSWORD, &a.ip, false).await;
        let body: Value = res.json().await.unwrap();
        let verify = json!({ "challenge": body["challenge"], "code": code.to_string() });
        let (status, text) = api
            .call(Method::POST, "/auth/2fa/verify", None, &a.ip, Some(verify))
            .await;
        assert_eq!(status, expected, "{which}: {text}");
    }
}

// The app's crash reports: taken without logging in (an app can crash before it), size-capped, and
// under the per-IP limit, so nobody can flood the log
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn crash_reports_are_taken_capped_and_limited() {
    let api = api().await;
    let ip = new_ip();
    let report = json!({ "kind": "crash", "message": "boom\nfake log line", "stack": "at x" });
    let (status, _) = api
        .call(
            Method::POST,
            "/client-errors",
            None,
            &ip,
            Some(report.clone()),
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    // No message: not a report
    let (status, _) = api
        .call(
            Method::POST,
            "/client-errors",
            None,
            &ip,
            Some(json!({ "kind": "crash" })),
        )
        .await;
    assert!(status.is_client_error(), "{status}");
    let big = json!({ "kind": "crash", "message": "x".repeat(20_000) });
    let (status, _) = api
        .call(Method::POST, "/client-errors", None, &ip, Some(big))
        .await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
    // This address's tries, all spent. Not by sending 30: on a slow machine they come back as fast
    let spent = connect(&api.state)
        .await
        .unwrap()
        .execute(
            "UPDATE dbo.RateLimits SET Tat = DATEADD(HOUR, 1, SYSUTCDATETIME())
             WHERE Bucket LIKE CONCAT(N'ip:', @P1)",
            &[&ip.replace("::1", "::%")],
        )
        .await
        .unwrap();
    assert_eq!(spent.total(), 1, "the reports above counted against it");
    for (from, expected) in [
        (&ip, StatusCode::TOO_MANY_REQUESTS),
        (&new_ip(), StatusCode::NO_CONTENT),
    ] {
        let body = Some(report.clone());
        let (status, _) = api
            .call(Method::POST, "/client-errors", None, from, body)
            .await;
        assert_eq!(status, expected, "{from}");
    }
}

// A crash report is emailed to ERROR_MAIL_TO, but the same error only once a day
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_crash_report_is_emailed_once() {
    let api = api().await;
    // Earlier runs on this database may have used up the hourly allowance
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "DELETE FROM dbo.RateLimits WHERE Bucket = 'error-mail'",
        &[],
    )
    .await
    .unwrap();
    let message = format!("boom {}", unique());
    let report = json!({ "kind": "crash", "message": message, "stack": "at x" });
    for _ in 0..2 {
        let (status, _) = api
            .call(
                Method::POST,
                "/client-errors",
                None,
                &new_ip(),
                Some(report.clone()),
            )
            .await;
        assert_eq!(status, StatusCode::NO_CONTENT);
    }
    assert!(api.mailed("errors@test.invalid", &message).await);
    assert!(
        !api.mailed_times("errors@test.invalid", &message, 2).await,
        "the same error is emailed once a day"
    );
}

// The hourly profile check asks without the photo; the first load (no query) still has it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_profile_leaves_the_photo_out_when_asked() {
    let api = api().await;
    let a = api.member().await;
    let photo = "/9j/4AAQSkZJRgABAQ==";
    let (status, text) = api
        .by(
            &a,
            Method::PUT,
            "/account/avatar",
            Some(json!({ "image": photo })),
        )
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let (_, full) = api.by(&a, Method::GET, "/account", None).await;
    assert_eq!(full["avatar"], photo);
    let (status, light) = api.by(&a, Method::GET, "/account?photo=false", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(light["avatar"], Value::Null);
    assert_eq!(light["email"], full["email"], "the rest is all there");
}

// Admin's member list counts a member's workouts: one they delete comes off it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn admin_counts_a_members_workouts_less_the_deleted() {
    let api = api().await;
    let (admin, sam) = (api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let press = api.own_exercise(&sam, "Counted press").await;
    let mut ids = Vec::new();
    for _ in 0..2 {
        let (_, saved) = api
            .by(
                &sam,
                Method::POST,
                "/workouts",
                Some(workout(&client_id(), press)),
            )
            .await;
        ids.push(saved["id"].clone());
    }
    let count = || async {
        let (_, list) = api.by(&admin, Method::GET, "/admin/users", None).await;
        list.as_array()
            .unwrap()
            .iter()
            .find(|u| u["id"] == sam.id)
            .unwrap()["workouts"]
            .clone()
    };
    assert_eq!(count().await, 2);
    let (status, _) = api
        .by(&sam, Method::DELETE, &format!("/workouts/{}", ids[0]), None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(count().await, 1);
    let (status, _) = api
        .by(&sam, Method::DELETE, &format!("/workouts/{}", ids[0]), None)
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND, "gone already");
    assert_eq!(count().await, 1, "a second delete takes nothing off");
}

// The Admin screen's role menu: one role each, and only an admin may change one
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_admin_sets_one_role_and_only_an_admin_can() {
    let api = api().await;
    let (admin, sam) = (api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let role = |r: &str| Some(json!({ "role": r }));
    let path = format!("/admin/users/{}/role", sam.id);
    let account = |m| api.by(m, Method::GET, "/account", None);

    assert_eq!(
        api.by(&admin, Method::PUT, &path, role("pt")).await.0,
        StatusCode::OK
    );
    let (_, profile) = account(&sam).await;
    assert_eq!(
        (profile["isCoach"].clone(), profile["plus"].clone()),
        (json!(true), json!(false))
    );
    let (_, list) = api.by(&admin, Method::GET, "/admin/users", None).await;
    let row = list
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["id"] == sam.id)
        .unwrap()
        .clone();
    assert_eq!(
        (row["isCoach"].clone(), row["isAdmin"].clone()),
        (json!(true), json!(false))
    );

    // Admin and PT are separate jobs: making a PT an admin ends their PT role
    assert_eq!(
        api.by(&admin, Method::PUT, &path, role("admin")).await.0,
        StatusCode::OK
    );
    assert_eq!(account(&sam).await.1["isCoach"], false);
    assert_eq!(
        api.by(&admin, Method::PUT, &path, role("member")).await.0,
        StatusCode::OK
    );
    assert_eq!(account(&sam).await.1["isCoach"], false);

    assert_eq!(
        api.by(&admin, Method::PUT, &path, role("boss")).await.0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        api.by(&sam, Method::PUT, &path, role("admin")).await.0,
        StatusCode::FORBIDDEN
    );
    let own = format!("/admin/users/{}/role", admin.id);
    assert_eq!(
        api.by(&admin, Method::PUT, &own, role("pt")).await.0,
        StatusCode::BAD_REQUEST
    );
}

// PT coaching (KAN-28) ---------------------------------------------------------------------------

// The id of the first invite waiting for `m`, as GET /me/coach lists it
async fn invite_id(api: &Api, m: &Member) -> i64 {
    let (_, mine) = api.by(m, Method::GET, "/me/coach", None).await;
    mine["invites"][0]["id"].as_i64().expect("an invite")
}

// Makes `pt` a PT with `client` as their accepted client; returns the link's id
async fn coached(api: &Api, pt: &Member, client: &Member) -> i64 {
    api.grant(pt, "IsCoach").await;
    let invite = json!({ "email": client.email });
    api.by(pt, Method::POST, "/coach/clients", Some(invite))
        .await;
    let id = invite_id(api, client).await;
    let accept = format!("/me/coach/{id}/accept");
    let (status, text) = api.by(client, Method::POST, &accept, None).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    id
}

fn routine_of(name: &str, exercise_id: i32) -> Value {
    json!({ "name": name, "exercises": [{ "exerciseId": exercise_id, "sets": 3 }] })
}

// The PT adds, changes and deletes; the client sees each change in their own list. A routine keeps
// saying who added it, whoever edits it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_edits_their_clients_routines() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let press = api.own_exercise(&sam, "Coached press").await;
    let at = format!("/coach/clients/{link}/routines");
    let (status, _) = api
        .by(
            &sam,
            Method::POST,
            "/routines",
            Some(routine_of("Mine", press)),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED);
    let (status, text) = api
        .by(&pt, Method::POST, &at, Some(routine_of("Theirs", press)))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");

    let names = |list: &Value| -> Vec<(String, bool)> {
        list.as_array()
            .unwrap()
            .iter()
            .map(|r| {
                (
                    r["name"].as_str().unwrap().to_string(),
                    r["fromPt"].as_bool().unwrap(),
                )
            })
            .collect()
    };
    let (_, seen) = api.by(&pt, Method::GET, &at, None).await;
    let (_, own) = api.by(&sam, Method::GET, "/routines", None).await;
    assert_eq!(seen, own, "the PT sees what the client sees");
    assert_eq!(
        names(&own),
        [("Mine".into(), false), ("Theirs".into(), true)]
    );
    // It's the client's routine, not one of the PT's own
    assert_eq!(
        api.by(&pt, Method::GET, "/routines", None).await.1,
        json!([])
    );

    // Either routine can be changed, and stays whose it was
    for (i, name) in [(0, "Mine 2"), (1, "Theirs 2")] {
        let path = format!("{at}/{}", own[i]["id"]);
        let (status, text) = api
            .by(&pt, Method::PUT, &path, Some(routine_of(name, press)))
            .await;
        assert_eq!(status, StatusCode::OK, "{text}");
    }
    let (_, own) = api.by(&sam, Method::GET, "/routines", None).await;
    assert_eq!(
        names(&own),
        [("Mine 2".into(), false), ("Theirs 2".into(), true)]
    );

    let gone = format!("{at}/{}", own[1]["id"]);
    assert_eq!(
        api.by(&pt, Method::DELETE, &gone, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.by(&pt, Method::DELETE, &gone, None).await.0,
        StatusCode::NOT_FOUND
    );
    let (_, own) = api.by(&sam, Method::GET, "/routines", None).await;
    assert_eq!(names(&own), [("Mine 2".into(), false)]);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_sets_targets_but_not_the_clients_answers() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/coach/clients/{link}/targets");
    let today = Day::today();
    let targets = |rest: Value| {
        let mut p = json!({ "goal": "bulk", "kcalTarget": 2200 });
        p.as_object_mut()
            .unwrap()
            .extend(rest.as_object().unwrap().clone());
        Some(p)
    };

    // The first save of all can be the PT's
    assert_eq!(
        api.by(&pt, Method::GET, &at, None).await,
        (StatusCode::OK, Value::Null)
    );
    let (status, text) = api.by(&pt, Method::PUT, &at, targets(json!({}))).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (_, health) = api.by(&sam, Method::GET, "/me/health", None).await;
    assert_eq!(health["kcalTarget"], 2200);

    let mine = json!({ "goal": "lose", "birthDate": "1990-05-04", "sex": "female", "heightCm": 170.0,
        "activity": 3, "kcalTarget": 1800, "weightKg": 70.5, "today": today });
    let (status, text) = api.by(&sam, Method::PUT, "/me/health", Some(mine)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (_, seen) = api.by(&pt, Method::GET, &at, None).await;
    assert_eq!(
        (&seen["goal"], &seen["kcalTarget"], &seen["weightKg"]),
        (&json!("lose"), &json!(1800), &json!(70.5))
    );
    for answer in ["birthDate", "sex", "heightCm", "activity"] {
        assert_eq!(seen[answer], Value::Null, "{answer} is the client's own");
    }

    // Whatever else the PT sends is dropped, a weigh-in too
    let sneaky = json!({ "birthDate": "2001-01-01", "sex": "male", "heightCm": 200.0, "activity": 5,
        "weightKg": 99.0, "today": today, "proteinTargetG": 150, "carbsTargetG": 220, "fatTargetG": 80 });
    let (status, text) = api.by(&pt, Method::PUT, &at, targets(sneaky)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let (_, health) = api.by(&sam, Method::GET, "/me/health", None).await;
    assert_eq!(
        health,
        json!({ "goal": "bulk", "birthDate": "1990-05-04", "sex": "female", "heightCm": 170.0,
            "activity": 3, "kcalTarget": 2200, "proteinTargetG": 150, "carbsTargetG": 220,
            "fatTargetG": 80, "weightKg": 70.5 })
    );
    let (status, _) = api
        .by(&pt, Method::PUT, &at, Some(json!({ "kcalTarget": 100 })))
        .await;
    assert_eq!(
        status,
        StatusCode::BAD_REQUEST,
        "the same limits as the client's"
    );
}

// The PT reads exactly what the client reads. Nobody else's: another client's workout isn't there
// under this one's link, and what the app says stays private has no route
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_reads_their_clients_log() {
    let api = api().await;
    let (pt, sam, kim) = (api.member().await, api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let kims = coached(&api, &pt, &kim).await;
    let today = Day::today().to_string();
    let press = api.own_exercise(&sam, "Logged press").await;
    let body = Some(workout(&client_id(), press));
    let done = api.by(&sam, Method::POST, "/workouts", body).await.1["id"].clone();
    let food = json!({ "date": today, "meal": "lunch", "name": "Oats", "kcal": 300 });
    api.by(&sam, Method::POST, "/me/food", Some(food)).await;
    let kg = json!({ "date": today, "kg": 70.5 });
    api.by(&sam, Method::PUT, "/me/weights", Some(kg)).await;

    let base = format!("/coach/clients/{link}");
    for (theirs, own) in [
        ("/workouts".to_string(), "/workouts".to_string()),
        (format!("/workouts/{done}"), format!("/workouts/{done}")),
        (
            format!("/food?date={today}"),
            format!("/me/food?date={today}"),
        ),
        ("/weights".to_string(), "/me/weights".to_string()),
    ] {
        let (status, seen) = api
            .by(&pt, Method::GET, &format!("{base}{theirs}"), None)
            .await;
        assert_eq!(status, StatusCode::OK, "{theirs}: {seen}");
        assert_eq!(seen, api.by(&sam, Method::GET, &own, None).await.1);
        assert!(seen.is_object() || seen.as_array().unwrap().len() == 1);
    }
    // The second page is empty, and a year the app can't take is refused as for the client
    let next = format!("{base}/workouts?offset=1");
    assert_eq!(api.by(&pt, Method::GET, &next, None).await.1, json!([]));
    let odd = format!("{base}/food?date=0001-01-01");
    let (status, _) = api.by(&pt, Method::GET, &odd, None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let wrong = format!("/coach/clients/{kims}/workouts/{done}");
    let (status, _) = api.by(&pt, Method::GET, &wrong, None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    // Looking is all there is
    let path = format!("{base}/workouts/{done}");
    let (status, _) = api.by(&pt, Method::DELETE, &path, None).await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    for private in ["water", "measurements", "avatar", "health"] {
        let path = format!("{base}/{private}?date={today}");
        let (status, _) = api.by(&pt, Method::GET, &path, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{private}");
    }
}

// Another PT, a plain member, a link that was never accepted, one that ended, and a client who
// closed their account: nobody gets in, on any route
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn only_the_active_links_own_pt_reaches_a_client() {
    let api = api().await;
    let (pt, other, sam, kim) = (
        api.member().await,
        api.member().await,
        api.member().await,
        api.member().await,
    );
    let link = coached(&api, &pt, &sam).await;
    coached(&api, &other, &kim).await;
    let press = api.own_exercise(&sam, "Private press").await;
    let at = format!("/coach/clients/{link}/routines");
    api.by(&pt, Method::POST, &at, Some(routine_of("Plan", press)))
        .await;
    let (_, before) = api.by(&sam, Method::GET, "/routines", None).await;
    let routine = before[0]["id"].as_i64().unwrap();
    let body = Some(workout(&client_id(), press));
    let done = api.by(&sam, Method::POST, "/workouts", body).await.1["id"].clone();
    let today = Day::today().to_string();

    let refused = |who, link: i64, expected: StatusCode| {
        let api = &api;
        let (done, today) = (&done, &today);
        async move {
            let base = format!("/coach/clients/{link}");
            let body = Some(routine_of("Taken", press));
            let one = format!("{base}/routines/{routine}");
            for (method, path, body) in [
                (Method::GET, format!("{base}/routines"), None),
                (Method::POST, format!("{base}/routines"), body.clone()),
                (Method::PUT, one.clone(), body),
                (Method::DELETE, one, None),
                (Method::GET, format!("{base}/targets"), None),
                (Method::GET, format!("{base}/workouts"), None),
                (Method::GET, format!("{base}/workouts/{done}"), None),
                (Method::GET, format!("{base}/food?date={today}"), None),
                (Method::GET, format!("{base}/weights"), None),
                (
                    Method::PUT,
                    format!("{base}/targets"),
                    Some(json!({ "kcalTarget": 2000 })),
                ),
            ] {
                let (status, text) = api.by(who, method.clone(), &path, body).await;
                assert_eq!(status, expected, "{method} {path}: {text}");
                if expected == StatusCode::GONE {
                    assert_eq!(text, "Client not found.", "{method} {path}");
                }
            }
        }
    };
    refused(&other, link, StatusCode::GONE).await;
    refused(&sam, link, StatusCode::FORBIDDEN).await;
    // The other PT's own client is no way in to Sam's routine
    let theirs = api.by(&other, Method::GET, "/coach/clients", None).await.1[0]["id"].clone();
    let (status, _) = api
        .by(
            &other,
            Method::DELETE,
            &format!("/coach/clients/{theirs}/routines/{routine}"),
            None,
        )
        .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let mut db = connect(&api.state).await.unwrap();
    for active in [0, 1] {
        db.execute(
            "UPDATE dbo.Users SET Active = @P1 WHERE Id = @P2",
            &[&active, &sam.id],
        )
        .await
        .unwrap();
        if active == 0 {
            refused(&pt, link, StatusCode::GONE).await;
        }
    }
    assert_eq!(
        api.by(&sam, Method::GET, "/routines", None).await.1,
        before,
        "nothing changed"
    );

    let end = format!("/me/coach/{link}/end");
    api.by(&sam, Method::POST, &end, None).await;
    refused(&pt, link, StatusCode::GONE).await;

    // An invite still waiting isn't a way in either
    let new = api.member().await;
    api.by(
        &pt,
        Method::POST,
        "/coach/clients",
        Some(json!({ "email": new.email })),
    )
    .await;
    refused(&pt, invite_id(&api, &new).await, StatusCode::GONE).await;
}

// What a member writes in the chat, as the app sends it
fn note(text: &str) -> Option<Value> {
    Some(json!({ "text": text, "sendId": client_id() }))
}

// Both ends write and read, each sees their own as theirs, and reading one shows its sender "Read"
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_and_their_client_message_each_other() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/chats/{link}/messages");
    let read = format!("/chats/{link}/read");
    let unread = |m| api.by(m, Method::GET, "/chats/unread", None);
    let chat = |m| api.by(m, Method::GET, &at, None);

    let (status, empty) = chat(&sam).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        empty,
        json!({ "messages": [], "more": false, "ended": false })
    );

    let hello = note("  Sore shoulder 💪🏽\nShould I rest?  ");
    let (status, sent) = api.by(&sam, Method::POST, &at, hello.clone()).await;
    assert_eq!(status, StatusCode::OK, "{sent}");
    assert_eq!(sent["text"], "Sore shoulder 💪🏽\nShould I rest?");
    assert_eq!(
        (&sent["mine"], &sent["readAt"]),
        (&json!(true), &Value::Null)
    );
    // Sent again, as a phone that never heard the answer would: still one
    let (status, again) = api.by(&sam, Method::POST, &at, hello).await;
    assert_eq!((status, &again), (StatusCode::OK, &sent));

    let (_, theirs) = chat(&pt).await;
    assert_eq!(theirs["messages"].as_array().unwrap().len(), 1);
    assert_eq!(theirs["messages"][0]["mine"], false);
    let one = |coach: bool| json!([{ "id": link, "coach": coach, "count": 1 }]);
    assert_eq!(unread(&pt).await.1, one(true), "looking isn't reading");
    assert_eq!(unread(&sam).await.1, json!([]), "nobody's own count");
    // The writer can't mark their own message read
    let up_to = Some(json!({ "upTo": sent["id"] }));
    api.by(&sam, Method::PUT, &read, up_to.clone()).await;
    assert_eq!(chat(&sam).await.1["messages"][0]["readAt"], Value::Null);
    let (status, _) = api.by(&pt, Method::PUT, &read, up_to).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(unread(&pt).await.1, json!([]));
    assert!(chat(&sam).await.1["messages"][0]["readAt"].is_string());

    api.by(&pt, Method::POST, &at, note("Rest it this week."))
        .await;
    assert_eq!(unread(&sam).await.1, one(false));
    let (_, mine) = api.by(&sam, Method::GET, "/me/coach", None).await;
    assert_eq!(mine["active"]["last"]["text"], "Rest it this week.");
    assert_eq!(mine["active"]["last"]["mine"], false);

    for bad in ["   ".to_string(), "a".repeat(2001), "a\u{202E}b".into()] {
        let (status, _) = api.by(&sam, Method::POST, &at, note(&bad)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    let long = "é".repeat(2000);
    let (status, sent) = api.by(&sam, Method::POST, &at, note(&long)).await;
    assert_eq!((status, sent["text"] == long), (StatusCode::OK, true));
}

// Only the writer changes or deletes a message, and both see what it says now
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_message_can_be_edited_and_deleted_by_its_writer() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/chats/{link}/messages");
    let (_, sent) = api.by(&sam, Method::POST, &at, note("Bench 80")).await;
    assert_eq!(sent["edited"], false);
    let one = format!("{at}/{}", sent["id"]);
    let words = |text: &str| Some(json!({ "text": text }));
    let theirs = || async { api.by(&pt, Method::GET, &at, None).await.1["messages"][0].clone() };

    for (method, body) in [(Method::PUT, words("Mine now")), (Method::DELETE, None)] {
        let (status, _) = api.by(&pt, method, &one, body).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "not the PT's to change");
    }
    let (status, _) = api.by(&sam, Method::PUT, &one, words("  ")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, now) = api.by(&sam, Method::PUT, &one, words(" Bench 85 ")).await;
    assert_eq!((status, &now["text"]), (StatusCode::OK, &json!("Bench 85")));
    let seen = theirs().await;
    assert_eq!(
        (&seen["text"], &seen["edited"], &seen["id"]),
        (&json!("Bench 85"), &json!(true), &sent["id"])
    );

    let unread = |n: usize| {
        let (api, pt) = (&api, &pt);
        async move {
            let (_, chats) = api.by(pt, Method::GET, "/chats/unread", None).await;
            assert_eq!(chats.as_array().unwrap().len(), n);
        }
    };
    unread(1).await;
    let (status, _) = api.by(&sam, Method::DELETE, &one, None).await;
    assert_eq!(status, StatusCode::OK);
    unread(0).await;
    assert_eq!(theirs().await["text"], "", "its place stays, not its words");
    for (method, body) in [(Method::PUT, words("Back")), (Method::DELETE, None)] {
        let (status, text) = api.by(&sam, method, &one, body).await;
        assert_eq!(
            (status, text),
            (
                StatusCode::NOT_FOUND,
                json!("That message has been deleted.")
            )
        );
    }

    // Once the coaching has ended the client reads what's left, and changes none of it
    let (_, sent) = api.by(&sam, Method::POST, &at, note("Bye")).await;
    let end = format!("/me/coach/{link}/end");
    api.by(&sam, Method::POST, &end, None).await;
    let one = format!("{at}/{}", sent["id"]);
    let (status, _) = api.by(&sam, Method::PUT, &one, words("Hi")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

// The app's open question: answered at once when it's behind, otherwise as something happens
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_wait_is_answered_as_a_message_is_sent_read_edited_or_deleted() {
    let api = api().await;
    let (pt, sam, kim) = (api.member().await, api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/chats/{link}/messages");
    let wait = async |who, seen: &Value| {
        let path = format!("/chats/wait?seen={seen}");
        let (status, news) = api.by(who, Method::GET, &path, None).await;
        assert_eq!(status, StatusCode::OK, "{news}");
        news["seen"].clone()
    };
    let soon = std::time::Duration::from_secs(5);
    let (first, other) = (wait(&pt, &json!(0)).await, wait(&kim, &json!(0)).await);

    let (_, sent) = api.by(&sam, Method::POST, &at, note("Hi")).await;
    let one = format!("{at}/{}", sent["id"]);
    // It happened between two waits: the next one doesn't miss it
    let mut seen = tokio::time::timeout(soon, wait(&pt, &first)).await.unwrap();
    assert_ne!(seen, first);
    for (who, method, path, body) in [
        (&sam, Method::POST, at.clone(), note("Again")),
        (
            &sam,
            Method::PUT,
            one.clone(),
            Some(json!({ "text": "Hey" })),
        ),
        (
            &pt,
            Method::PUT,
            format!("/chats/{link}/read"),
            Some(json!({ "upTo": sent["id"] })),
        ),
        (&sam, Method::DELETE, one.clone(), None),
    ] {
        let act = async {
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            api.by(who, method.clone(), &path, body).await
        };
        let answered = tokio::time::timeout(soon, async { tokio::join!(wait(&pt, &seen), act).0 });
        let now = answered.await.expect("the wait ends with the change");
        assert_ne!(now, seen, "{method} {path}");
        seen = now;
    }
    // Someone else's chat is no news
    let quiet =
        tokio::time::timeout(std::time::Duration::from_millis(500), wait(&kim, &other)).await;
    assert!(quiet.is_err());
    let res = api.http.get(format!("{}/chats/wait", api.base)).send();
    assert_eq!(res.await.unwrap().status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_long_chat_comes_a_page_at_a_time() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "INSERT INTO dbo.Messages (LinkId, FromCoach, Body, SendId)
         SELECT @P1, 1, value, value FROM GENERATE_SERIES(1, 101)",
        &[&(link as i32)],
    )
    .await
    .unwrap();
    let mut seen = Vec::new();
    let mut before = String::new();
    for (size, more) in [(50, true), (50, true), (1, false)] {
        let path = format!("/chats/{link}/messages{before}");
        let (_, page) = api.by(&sam, Method::GET, &path, None).await;
        let list = page["messages"].as_array().unwrap().clone();
        assert_eq!((list.len(), &page["more"]), (size, &json!(more)));
        before = format!("?before={}", list[0]["id"]);
        seen.splice(0..0, list);
    }
    let texts: Vec<_> = seen.iter().map(|m| m["text"].as_str().unwrap()).collect();
    let all: Vec<_> = (1..=101).map(|n| n.to_string()).collect();
    assert_eq!(texts, all);
}

// Only the two people in a chat reach it. Ending it shuts the PT out at once; the client keeps what
// was said, can't add to it, and clears it when they like
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn ending_coaching_leaves_the_messages_to_the_client_alone() {
    let api = api().await;
    let (pt, sam, kim) = (api.member().await, api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let chat = format!("/chats/{link}");
    let at = format!("{chat}/messages");
    let refused = |who, how: &'static str| {
        let (api, chat, at) = (&api, &chat, &at);
        async move {
            for (method, path, body) in [
                (Method::GET, at.clone(), None),
                (Method::POST, at.clone(), note("Hi")),
                (
                    Method::PUT,
                    format!("{at}/1"),
                    Some(json!({ "text": "Hi" })),
                ),
                (Method::DELETE, format!("{at}/1"), None),
                (
                    Method::PUT,
                    format!("{chat}/read"),
                    Some(json!({ "upTo": i32::MAX })),
                ),
                (
                    Method::POST,
                    format!("{chat}/report"),
                    Some(json!({ "why": "" })),
                ),
                (Method::DELETE, chat.clone(), None),
            ] {
                let (status, text) = api.by(who, method.clone(), &path, body).await;
                assert_eq!(status, StatusCode::NOT_FOUND, "{how}: {method} {path}");
                assert_eq!(text, "This chat has ended.", "{how}: {method} {path}");
            }
        }
    };
    api.by(&pt, Method::POST, &at, note("See you Monday")).await;
    api.by(&sam, Method::POST, &at, note("Great")).await;
    refused(&kim, "someone else").await;
    for m in [&pt, &sam] {
        let (status, _) = api.by(m, Method::DELETE, &chat, None).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "not while it's going on");
    }

    // A client who deactivated is out of their PT's reach until they come back
    let mut db = connect(&api.state).await.unwrap();
    for active in [0, 1] {
        db.execute(
            "UPDATE dbo.Users SET Active = @P1 WHERE Id = @P2",
            &[&active, &sam.id],
        )
        .await
        .unwrap();
        let (_, waiting) = api.by(&pt, Method::GET, "/chats/unread", None).await;
        assert_eq!(waiting.as_array().unwrap().len() as i32, active);
        if active == 0 {
            refused(&pt, "deactivated").await;
        }
    }

    let end = format!("/me/coach/{link}/end");
    api.by(&sam, Method::POST, &end, None).await;
    refused(&pt, "ended").await;
    assert_eq!(
        api.by(&pt, Method::GET, "/chats/unread", None).await.1,
        json!([])
    );
    let (_, kept) = api.by(&sam, Method::GET, &at, None).await;
    assert_eq!(kept["ended"], true);
    assert_eq!(kept["messages"].as_array().unwrap().len(), 2);
    let (status, _) = api.by(&sam, Method::POST, &at, note("Still there?")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (_, account) = api.by(&sam, Method::GET, "/account", None).await;
    assert_eq!(
        (&account["hasPt"], &account["pastPt"]),
        (&json!(false), &json!(true))
    );
    let (_, mine) = api.by(&sam, Method::GET, "/me/coach", None).await;
    assert_eq!(mine["active"], Value::Null);
    assert_eq!(mine["past"][0]["id"], link);
    assert!(mine["past"][0]["endedAt"].is_string());

    let (status, _) = api.by(&sam, Method::DELETE, &chat, None).await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, account) = api.by(&sam, Method::GET, "/account", None).await;
    assert_eq!(account["pastPt"], false);
    assert_eq!(
        api.by(&sam, Method::GET, "/me/coach", None).await.1["past"],
        json!([])
    );
}

// The chat goes to support with who's who, and answers go to whoever reported it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_reported_chat_is_emailed_to_support() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let word = format!("rude-{}", unique());
    api.by(
        &pt,
        Method::POST,
        &format!("/chats/{link}/messages"),
        note(&word),
    )
    .await;
    let report = format!("/chats/{link}/report");
    let why = Some(json!({ "why": "Not okay." }));
    for _ in 0..3 {
        let (status, text) = api.by(&sam, Method::POST, &report, why.clone()).await;
        assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    }
    assert!(api.mailed_times("support@test.invalid", &word, 3).await);
    let mail = api.mail.lock().unwrap().join("\n");
    assert!(mail.contains(&format!("Reply-To: {}", sam.email)), "{mail}");
    assert!(mail.contains(&format!("(member {})", pt.id)) && mail.contains("Not okay."));
    let (status, _) = api.by(&sam, Method::POST, &report, why).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
}

// A free member's 3 are their own: the PT's come on top. And the PT's own exercises stay the PT's
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn pt_routines_dont_use_a_free_members_slots() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/coach/clients/{link}/routines");
    let press = api.own_exercise(&sam, "Slot press").await;
    let add = |who, path, exercise| {
        let body = Some(routine_of("One more", exercise));
        let api = &api;
        async move { api.by(who, Method::POST, path, body).await.0 }
    };
    assert_eq!(add(&pt, &at, press).await, StatusCode::CREATED);
    for _ in 0..3 {
        assert_eq!(add(&sam, "/routines", press).await, StatusCode::CREATED);
    }
    assert_eq!(add(&sam, "/routines", press).await, StatusCode::FORBIDDEN);
    assert_eq!(add(&pt, &at, press).await, StatusCode::CREATED);

    let theirs = api.own_exercise(&pt, "PT's own press").await;
    assert_eq!(add(&pt, &at, theirs).await, StatusCode::BAD_REQUEST);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_invites_a_member_who_accepts_and_later_ends_it() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    api.grant(&pt, "IsCoach").await;
    let invite = |email: &str| Some(json!({ "email": email }));

    // A member can't use PT routes
    assert_eq!(
        api.by(&sam, Method::POST, "/coach/clients", invite(&pt.email))
            .await
            .0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        api.by(&sam, Method::GET, "/coach/clients", None).await.0,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        api.by(&pt, Method::POST, "/coach/clients", invite(&pt.email))
            .await
            .0,
        StatusCode::BAD_REQUEST,
        "not yourself"
    );

    // Upper case and spaces are the same email
    let shouted = format!(" {} ", sam.email.to_uppercase());
    assert_eq!(
        api.by(&pt, Method::POST, "/coach/clients", invite(&shouted))
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&pt, Method::POST, "/coach/clients", invite(&sam.email))
            .await
            .0,
        StatusCode::OK,
        "again: still one invite"
    );
    let (_, list) = api.by(&pt, Method::GET, "/coach/clients", None).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    assert_eq!(list[0]["status"], "invited");
    assert!(
        list[0]["name"].is_null(),
        "a waiting invite shows its email only"
    );

    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["ptInvites"],
        1
    );
    let id = invite_id(&api, &sam).await;
    assert_eq!(
        api.by(&sam, Method::POST, &format!("/me/coach/{id}/accept"), None)
            .await
            .0,
        StatusCode::OK
    );
    let (_, profile) = api.by(&sam, Method::GET, "/account", None).await;
    assert_eq!(
        (profile["hasPt"].clone(), profile["ptInvites"].clone()),
        (json!(true), json!(0))
    );
    let (_, mine) = api.by(&sam, Method::GET, "/me/coach", None).await;
    assert_eq!(mine["active"]["name"], "Test Member");
    let (_, list) = api.by(&pt, Method::GET, "/coach/clients", None).await;
    assert_eq!(
        (list[0]["status"].clone(), list[0]["name"].clone()),
        (json!("active"), json!("Test Member"))
    );

    // While Sam is the PT's client, inviting them again says why it can't
    let (status, text) = api
        .by(&pt, Method::POST, "/coach/clients", invite(&sam.email))
        .await;
    assert_eq!(status, StatusCode::CONFLICT, "{text}");
    assert!(
        text.as_str().unwrap().contains("already your client"),
        "{text}"
    );

    // The client ends it, and that blocks this PT: the next invite makes nothing, and says so
    assert_eq!(
        api.by(&sam, Method::POST, &format!("/me/coach/{id}/end"), None)
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["hasPt"],
        false
    );
    assert_eq!(
        api.by(&pt, Method::POST, "/coach/clients", invite(&sam.email))
            .await
            .0,
        StatusCode::CONFLICT
    );
    assert_eq!(
        api.by(&pt, Method::GET, "/coach/clients", None).await.1,
        json!([])
    );
}

// A PT ending it doesn't block them; declining doesn't either. The PT can cancel a waiting invite
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_can_cancel_end_and_invite_again() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    api.grant(&pt, "IsCoach").await;
    let invite = Some(json!({ "email": sam.email }));
    let first = |list: Value| list[0]["id"].as_i64().unwrap();

    api.by(&pt, Method::POST, "/coach/clients", invite.clone())
        .await;
    let id = first(api.by(&pt, Method::GET, "/coach/clients", None).await.1);
    assert_eq!(
        api.by(&pt, Method::POST, &format!("/coach/clients/{id}/end"), None)
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["ptInvites"],
        0,
        "cancelled"
    );

    api.by(&pt, Method::POST, "/coach/clients", invite.clone())
        .await;
    let id = invite_id(&api, &sam).await;
    assert_eq!(
        api.by(&sam, Method::POST, &format!("/me/coach/{id}/decline"), None)
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&pt, Method::GET, "/coach/clients", None).await.1,
        json!([])
    );

    api.by(&pt, Method::POST, "/coach/clients", invite.clone())
        .await;
    let id = invite_id(&api, &sam).await;
    api.by(&sam, Method::POST, &format!("/me/coach/{id}/accept"), None)
        .await;
    assert_eq!(
        api.by(&pt, Method::POST, &format!("/coach/clients/{id}/end"), None)
            .await
            .0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["hasPt"],
        false
    );
    api.by(&pt, Method::POST, "/coach/clients", invite).await;
    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["ptInvites"],
        1,
        "the PT ended it, so they may ask again"
    );
}

// The answer, and the PT's list, are the same whether or not the email has an account
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_invite_answers_the_same_for_anyone() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    api.grant(&pt, "IsCoach").await;
    let nobody = format!("nobody-{}@test.invalid", unique());
    for email in [&sam.email, &nobody] {
        let (status, body) = api
            .by(
                &pt,
                Method::POST,
                "/coach/clients",
                Some(json!({ "email": email })),
            )
            .await;
        assert_eq!((status, body), (StatusCode::OK, json!("")));
    }
    let (_, list) = api.by(&pt, Method::GET, "/coach/clients", None).await;
    let rows: Vec<_> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|r| (r["status"].clone(), r["name"].clone()))
        .collect();
    assert_eq!(rows, vec![(json!("invited"), Value::Null); 2]);
    let bad = api
        .by(
            &pt,
            Method::POST,
            "/coach/clients",
            Some(json!({ "email": "not an email" })),
        )
        .await;
    assert_eq!(bad.0, StatusCode::BAD_REQUEST);
}

// Knowing a link's id isn't enough: it has to be your invite, your PT or your client
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_cant_take_someone_elses_invite() {
    let api = api().await;
    let (pt, other_pt, sam, eve) = (
        api.member().await,
        api.member().await,
        api.member().await,
        api.member().await,
    );
    api.grant(&pt, "IsCoach").await;
    api.grant(&other_pt, "IsCoach").await;
    api.by(
        &pt,
        Method::POST,
        "/coach/clients",
        Some(json!({ "email": sam.email })),
    )
    .await;
    let id = invite_id(&api, &sam).await;
    for action in ["accept", "decline", "end"] {
        let status = api
            .by(
                &eve,
                Method::POST,
                &format!("/me/coach/{id}/{action}"),
                None,
            )
            .await
            .0;
        assert_eq!(status, StatusCode::NOT_FOUND, "{action}");
    }
    assert_eq!(
        api.by(
            &other_pt,
            Method::POST,
            &format!("/coach/clients/{id}/end"),
            None
        )
        .await
        .0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        api.by(&sam, Method::POST, &format!("/me/coach/{id}/accept"), None)
            .await
            .0,
        StatusCode::OK,
        "still Sam's"
    );
    // Once it's a link: not Eve's PT (404), and Eve isn't a PT at all (403)
    for (path, refused) in [
        (format!("/me/coach/{id}/end"), StatusCode::NOT_FOUND),
        (format!("/coach/clients/{id}/end"), StatusCode::FORBIDDEN),
    ] {
        assert_eq!(
            api.by(&eve, Method::POST, &path, None).await.0,
            refused,
            "{path}"
        );
    }
    assert_eq!(
        api.by(&sam, Method::GET, "/account", None).await.1["hasPt"],
        true
    );
}

// One PT at a time: the second invite waits until the first PT is ended
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_second_pt_waits_until_the_first_is_ended() {
    let api = api().await;
    let (pt1, pt2, sam) = (api.member().await, api.member().await, api.member().await);
    for pt in [&pt1, &pt2] {
        api.grant(pt, "IsCoach").await;
        api.by(
            pt,
            Method::POST,
            "/coach/clients",
            Some(json!({ "email": sam.email })),
        )
        .await;
    }
    let (_, mine) = api.by(&sam, Method::GET, "/me/coach", None).await;
    let ids: Vec<i64> = mine["invites"]
        .as_array()
        .unwrap()
        .iter()
        .map(|i| i["id"].as_i64().unwrap())
        .collect();
    assert_eq!(ids.len(), 2);
    let accept: Vec<String> = ids
        .iter()
        .map(|id| format!("/me/coach/{id}/accept"))
        .collect();
    assert_eq!(
        api.by(&sam, Method::POST, &accept[0], None).await.0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&sam, Method::POST, &accept[1], None).await.0,
        StatusCode::CONFLICT
    );
    api.by(
        &sam,
        Method::POST,
        &format!("/me/coach/{}/end", ids[0]),
        None,
    )
    .await;
    assert_eq!(
        api.by(&sam, Method::POST, &accept[1], None).await.0,
        StatusCode::OK
    );
}

// An admin making a PT a member again ends their clients and waiting invites
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn taking_pt_away_ends_their_links() {
    let api = api().await;
    let (admin, pt, sam, kim) = (
        api.member().await,
        api.member().await,
        api.member().await,
        api.member().await,
    );
    api.grant(&admin, "IsAdmin").await;
    let role = |r: &str| Some(json!({ "role": r }));
    let path = format!("/admin/users/{}/role", pt.id);
    api.by(&admin, Method::PUT, &path, role("pt")).await;
    for m in [&sam, &kim] {
        api.by(
            &pt,
            Method::POST,
            "/coach/clients",
            Some(json!({ "email": m.email })),
        )
        .await;
    }
    let id = invite_id(&api, &sam).await;
    api.by(&sam, Method::POST, &format!("/me/coach/{id}/accept"), None)
        .await;

    assert_eq!(
        api.by(&admin, Method::PUT, &path, role("member")).await.0,
        StatusCode::OK
    );
    assert_eq!(
        api.by(&sam, Method::GET, "/me/coach", None).await.1,
        json!({ "invites": [], "active": null, "past": [] })
    );
    assert_eq!(
        api.by(&kim, Method::GET, "/account", None).await.1["ptInvites"],
        0
    );
    assert_eq!(
        api.by(&pt, Method::GET, "/coach/clients", None).await.0,
        StatusCode::FORBIDDEN
    );
    // Made a PT again, they start with no clients: the old ones aren't brought back
    api.by(&admin, Method::PUT, &path, role("pt")).await;
    assert_eq!(
        api.by(&pt, Method::GET, "/coach/clients", None).await.1,
        json!([])
    );
}

// The block goes with the member, not the address: a new email doesn't get round it, and whoever gets
// the old address isn't blocked. When they delete their account, the first member's block stays
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_client_who_ended_it_stays_blocked_at_a_new_email() {
    let api = api().await;
    let (pt, sam, kim) = (api.member().await, api.member().await, api.member().await);
    api.grant(&pt, "IsCoach").await;
    let invite = |email: &str| {
        let body = Some(json!({ "email": email }));
        api.by(&pt, Method::POST, "/coach/clients", body)
    };
    let clients = || api.by(&pt, Method::GET, "/coach/clients", None);
    invite(&sam.email).await;
    let id = invite_id(&api, &sam).await;
    for action in ["accept", "end"] {
        let path = format!("/me/coach/{id}/{action}");
        assert_eq!(
            api.by(&sam, Method::POST, &path, None).await.0,
            StatusCode::OK
        );
    }

    let moved = format!("moved-{}@test.invalid", unique());
    api.set_email(sam.id, &moved).await;
    assert_eq!(invite(&moved).await.0, StatusCode::CONFLICT);
    assert_eq!(
        clients().await.1,
        json!([]),
        "still blocked at the new address"
    );

    api.set_email(kim.id, &sam.email).await;
    invite(&sam.email).await;
    assert_eq!(
        api.by(&kim, Method::GET, "/account", None).await.1["ptInvites"],
        1,
        "Kim has Sam's old address, and isn't blocked"
    );

    let erase = Some(json!({ "password": PASSWORD }));
    let (status, text) = api.by(&kim, Method::DELETE, "/auth/erase", erase).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    assert_eq!(clients().await.1, json!([]), "Kim's invite went with her");
    invite(&moved).await;
    assert_eq!(clients().await.1, json!([]), "Sam's block didn't");
}

// Making a PT an admin ends their PT role and their links to clients
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_pt_made_an_admin_loses_their_clients() {
    let api = api().await;
    let (admin, pt, sam) = (api.member().await, api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    api.grant(&pt, "IsCoach").await;
    api.by(
        &pt,
        Method::POST,
        "/coach/clients",
        Some(json!({ "email": sam.email })),
    )
    .await;
    let id = invite_id(&api, &sam).await;
    api.by(&sam, Method::POST, &format!("/me/coach/{id}/accept"), None)
        .await;

    let give = async |m: &Member, role: &str| {
        let path = format!("/admin/users/{}/role", m.id);
        api.by(&admin, Method::PUT, &path, Some(json!({ "role": role })))
            .await
    };
    let roles = async || {
        let (_, list) = api.by(&admin, Method::GET, "/admin/users", None).await;
        let row = list
            .as_array()
            .unwrap()
            .iter()
            .find(|u| u["id"] == pt.id)
            .unwrap()
            .clone();
        (row["isAdmin"].clone(), row["isCoach"].clone())
    };
    assert_eq!(give(&pt, "admin").await.0, StatusCode::OK);
    assert_eq!(roles().await, (json!(true), json!(false)));
    assert_eq!(
        api.by(&sam, Method::GET, "/me/coach", None).await.1["active"],
        Value::Null,
        "their client's link ended"
    );
    assert_eq!(give(&pt, "member").await.0, StatusCode::OK);
    assert_eq!(roles().await, (json!(false), json!(false)));
    assert_eq!(
        give(&admin, "member").await.0,
        StatusCode::BAD_REQUEST,
        "not your own"
    );
}

// The hourly clean-up's procedure, run as gym_app like the API, so this also proves its grant
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn old_unanswered_invites_are_deleted() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let (old, new, declined, cancelled) = (
        format!("old-{}@test.invalid", unique()),
        format!("new-{}@test.invalid", unique()),
        format!("declined-{}@test.invalid", unique()),
        format!("cancelled-{}@test.invalid", unique()),
    );
    let mut db = connect(&api.state).await.unwrap();
    // Also one the PT cancelled before anyone answered (gone), and an old link Sam ended (kept: it
    // stops this PT inviting Sam again)
    db.execute(
        "INSERT INTO dbo.Coaching (CoachId, Email, CreatedAt) VALUES
             (@P1, @P2, DATEADD(DAY, -31, SYSUTCDATETIME())), (@P1, @P3, SYSUTCDATETIME());
         INSERT INTO dbo.Coaching (CoachId, Email, Status, CreatedAt, EndedAt) VALUES
             (@P1, @P4, 'declined', DATEADD(DAY, -40, SYSUTCDATETIME()), DATEADD(DAY, -31, SYSUTCDATETIME()));
         INSERT INTO dbo.Coaching (CoachId, Email, ClientId, Status, EndedBy, CreatedAt, EndedAt) VALUES
             (@P1, @P5, NULL, 'ended', @P1, DATEADD(DAY, -31, SYSUTCDATETIME()), DATEADD(DAY, -30, SYSUTCDATETIME())),
             (@P1, @P6, @P7, 'ended', @P7, DATEADD(DAY, -60, SYSUTCDATETIME()), DATEADD(DAY, -40, SYSUTCDATETIME()))",
        &[&pt.id, &old, &new, &declined, &cancelled, &sam.email, &sam.id],
    )
    .await
    .unwrap();
    db.execute("EXEC dbo.ExpireInvites", &[]).await.unwrap();
    let left: Vec<String> = all_rows(
        &mut db,
        "SELECT Email FROM dbo.Coaching WHERE CoachId = @P1 ORDER BY Id",
        &[&pt.id],
    )
    .await
    .unwrap()
    .iter()
    .filter_map(|r| r.get::<&str, _>(0).map(String::from))
    .collect();
    assert_eq!(left, vec![new, sam.email]);
}

// Changing email says when an address is taken, so a member gets a few tries at it, not a way to go
// through a list of addresses. One already taken spends a try too
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_can_only_ask_about_a_few_addresses() {
    let api = api().await;
    let (m, other) = (api.member().await, api.member().await);
    let ask = async |who: &Member, email: &str| {
        let body = json!({ "email": email, "password": PASSWORD });
        api.by(who, Method::POST, "/account/email", Some(body))
            .await
            .0
    };
    for _ in 0..5 {
        assert_eq!(ask(&m, &other.email).await, StatusCode::CONFLICT);
    }
    assert_eq!(
        ask(&m, &other.email).await,
        StatusCode::TOO_MANY_REQUESTS,
        "a 6th"
    );
    assert_eq!(
        ask(&other, &m.email).await,
        StatusCode::CONFLICT,
        "their own tries, not everyone's"
    );
}

// A stolen session doesn't get more guesses at the password than logging in does: the same 10 tries,
// which the login screen then counts too. From another address the member can still change it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn guessing_the_password_inside_an_account_is_limited_like_logging_in() {
    let api = api().await;
    let m = api.member().await;
    let change = async |ip: &str, current: &str| {
        let body = json!({ "current": current, "new": "another-Long-one-7!" });
        api.call(
            Method::POST,
            "/auth/password",
            Some(&m.token),
            ip,
            Some(body),
        )
        .await
        .0
    };
    let thief = new_ip();
    for _ in 0..10 {
        assert_eq!(change(&thief, "wrong").await, StatusCode::BAD_REQUEST);
    }
    assert_eq!(
        change(&thief, PASSWORD).await,
        StatusCode::TOO_MANY_REQUESTS,
        "an 11th, even the right one"
    );
    assert_eq!(
        api.login(&m.email, PASSWORD, &thief, false).await.status(),
        StatusCode::UNAUTHORIZED,
        "nor at login"
    );
    assert_eq!(change(&m.ip, PASSWORD).await, StatusCode::OK);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_renames_and_changes_email_only_once_the_link_is_opened() {
    let api = api().await;
    let (m, other) = (api.member().await, api.member().await);
    let name = |first: &str| json!({ "firstName": first, "lastName": "Lee" });
    let (status, text) = api
        .by(&m, Method::PUT, "/account/name", Some(name(" Sam ")))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let blank = api
        .by(&m, Method::PUT, "/account/name", Some(name(" ")))
        .await;
    assert_eq!(blank.0, StatusCode::BAD_REQUEST);
    let (_, profile) = api.by(&m, Method::GET, "/account", None).await;
    assert_eq!(
        (&profile["firstName"], &profile["lastName"]),
        (&json!("Sam"), &json!("Lee"))
    );

    let new = format!("moved-{}@test.invalid", unique());
    let ask = async |email: &str, password: &str| {
        let body = json!({ "email": email, "password": password });
        api.by(&m, Method::POST, "/account/email", Some(body))
            .await
            .0
    };
    assert_eq!(
        ask(&other.email, PASSWORD).await,
        StatusCode::CONFLICT,
        "taken"
    );
    assert_eq!(
        ask(&new, "wrong").await,
        StatusCode::BAD_REQUEST,
        "wrong password"
    );
    assert_eq!(ask(&new.to_uppercase(), PASSWORD).await, StatusCode::OK);
    assert!(api.mailed(&new, "Confirm your new Repnetic email").await);
    assert_eq!(
        api.user_id(&m.email).await,
        Some(m.id),
        "unchanged until the link"
    );

    // ver: the SessionVersion when the link was asked for
    let open = async |ver: i32, from: &str, to: &str| {
        let token = make_email_token(m.id, ver, from, to, &api.state.jwt_secret).unwrap();
        let body = json!({ "token": token });
        api.call(Method::POST, "/auth/email", None, &m.ip, Some(body))
            .await
            .0
    };
    let ver = api.session_version(m.id).await;
    assert_eq!(open(ver, &m.email, &new).await, StatusCode::OK);
    assert_eq!(api.user_id(&new).await, Some(m.id));
    assert!(
        api.mailed(&m.email, "Your Repnetic account was changed")
            .await,
        "old address told"
    );
    assert_eq!(
        open(ver, &m.email, &new).await,
        StatusCode::BAD_REQUEST,
        "works once"
    );
    assert_eq!(
        api.by(&m, Method::GET, "/account", None).await.0,
        StatusCode::UNAUTHORIZED,
        "signed out everywhere, to log in with the new address"
    );
    // Changed back with a new link, the first one still doesn't work: it's spent, not just stale
    assert_eq!(open(ver + 1, &new, &m.email).await, StatusCode::OK);
    assert_eq!(
        open(ver, &m.email, &new).await,
        StatusCode::BAD_REQUEST,
        "still spent, back on its old address"
    );
    assert_eq!(api.user_id(&m.email).await, Some(m.id));
    assert_eq!(
        api.login(&m.email, PASSWORD, &m.ip, false).await.status(),
        StatusCode::OK
    );
    // Someone took the address after the link was sent
    let ver = api.session_version(m.id).await;
    assert_eq!(
        open(ver, &m.email, &other.email).await,
        StatusCode::CONFLICT
    );
    // Not once the account is deactivated
    let mut db = connect(&api.state).await.unwrap();
    db.execute("UPDATE dbo.Users SET Active = 0 WHERE Id = @P1", &[&m.id])
        .await
        .unwrap();
    assert_eq!(
        open(ver, &m.email, &new).await,
        StatusCode::BAD_REQUEST,
        "deactivated"
    );
}

// Stripe mails receipts and failed-payment notices to the email it was given at checkout, so a
// paying member's new email goes to Stripe too
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_paying_member_who_changes_email_is_moved_in_stripe_too() {
    let api = api().await;
    let m = api.member().await;
    let customer = format!("cus_{}", unique());
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Users SET StripeCustomerId = @P1 WHERE Id = @P2",
        &[&customer.as_str(), &m.id],
    )
    .await
    .unwrap();
    let new = format!("moved-{}@test.invalid", unique());
    let ver = api.session_version(m.id).await;
    let token = make_email_token(m.id, ver, &m.email, &new, &api.state.jwt_secret).unwrap();
    let body = json!({ "token": token });
    let (status, text) = api
        .call(Method::POST, "/auth/email", None, &m.ip, Some(body))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let calls = api.apple_calls.lock().unwrap();
    let sent = calls
        .iter()
        .find(|(kind, f)| *kind == "stripe-customer" && f["id"] == customer)
        .map(|(_, f)| &f["email"]);
    assert_eq!(sent, Some(&new));
}

// A reset link mailed before the member moved to another email is no use: that inbox may not be theirs
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_reset_link_dies_once_the_email_changes() {
    let api = api().await;
    let m = api.member().await;
    let mut db = connect(&api.state).await.unwrap();
    let hash: String = one_row(
        &mut db,
        "SELECT PasswordHash FROM dbo.Users WHERE Id = @P1",
        &[&m.id],
    )
    .await
    .unwrap()
    .and_then(|r| r.get::<&str, _>(0).map(String::from))
    .unwrap();
    let secret = &api.state.jwt_secret;
    let old_inbox = make_self_reset_token(m.id, secret, &m.email, &hash).unwrap();
    let moved = format!("moved-{}@test.invalid", unique());
    api.set_email(m.id, &moved).await;
    let reset = |token: String| {
        let body = json!({ "token": token, "password": "fresh-Lantern-orbit-42!" });
        api.call(Method::POST, "/auth/reset", None, &m.ip, Some(body))
    };
    assert_eq!(reset(old_inbox).await.0, StatusCode::BAD_REQUEST);
    let new_inbox = make_self_reset_token(m.id, secret, &moved, &hash).unwrap();
    let (status, text) = reset(new_inbox).await;
    assert_eq!(
        status,
        StatusCode::OK,
        "one for the new address works: {text}"
    );
}

// Someone signs up with another person's email and a date of birth; that person resets the password
// from their inbox. The stranger's date never reaches their profile, even if the confirm link is
// opened afterwards
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_reset_drops_a_date_of_birth_waiting_from_sign_up() {
    let api = api().await;
    let ip = new_ip();
    let email = format!("reset-{}@test.invalid", unique());
    let body = json!({ "firstName": "Not", "lastName": "Owner", "email": email, "password": PASSWORD, "birthDate": "1990-05-17" });
    let (status, _) = api
        .call(Method::POST, "/auth/register", None, &ip, Some(body))
        .await;
    assert_eq!(status, StatusCode::OK);
    let id = api.user_id(&email).await.unwrap();
    let mut db = connect(&api.state).await.unwrap();
    let hash: String = one_row(
        &mut db,
        "SELECT PasswordHash FROM dbo.Users WHERE Id = @P1",
        &[&id],
    )
    .await
    .unwrap()
    .and_then(|r| r.get::<&str, _>(0).map(String::from))
    .unwrap();
    let password = "fresh-Lantern-orbit-42!";
    let token = make_self_reset_token(id, &api.state.jwt_secret, &email, &hash).unwrap();
    let body = json!({ "token": token, "password": password });
    let (status, text) = api
        .call(Method::POST, "/auth/reset", None, &ip, Some(body))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let pending_sql =
        "SELECT COUNT(*) FROM dbo.Users WHERE Id = @P1 AND PendingBirthDate IS NOT NULL";
    assert_eq!(count_rows(&mut db, pending_sql, &[&id]).await.unwrap(), 0);
    // An older API's reset confirms the email but leaves the date: put it back, as that would
    db.execute(
        "UPDATE dbo.Users SET PendingBirthDate = '1990-05-17' WHERE Id = @P1",
        &[&id],
    )
    .await
    .unwrap();
    let link = make_verify_token(id, &api.state.jwt_secret).unwrap();
    api.call(
        Method::POST,
        "/auth/verify",
        None,
        &ip,
        Some(json!({ "token": link })),
    )
    .await;
    let res = api.login(&email, password, &ip, false).await;
    let token = res.json::<Value>().await.unwrap()["accessToken"]
        .as_str()
        .unwrap()
        .to_string();
    let (_, health) = api
        .call(Method::GET, "/me/health", Some(&token), &ip, None)
        .await;
    assert_eq!(health["birthDate"], Value::Null, "{health}");
}

// Marketing emails go only to a confirmed member who said yes, and never to an address that said stop,
// whether a member's or not
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn marketing_emails_need_a_yes_and_a_stop_is_kept() {
    let api = api().await;
    let (admin, m) = (api.member().await, api.member().await);
    let on = |on: bool| Some(json!({ "on": on }));
    let (status, _) = api.by(&m, Method::GET, "/admin/marketing", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    api.grant(&admin, "IsAdmin").await;
    // Which lists an address is on: (to email, never to email)
    let lists = async |email: &str| {
        let all = api
            .by(&admin, Method::GET, "/admin/marketing", None)
            .await
            .1;
        let on = |list: &str| {
            let list = all[list].as_array().unwrap();
            list.iter()
                .any(|a| a["email"] == email && a["at"].is_string())
        };
        (on("optedIn"), on("optedOut"))
    };
    let shown = async || api.by(&m, Method::GET, "/account", None).await.1["marketing"].clone();
    let stop = async |email: &str| {
        let body = Some(json!({ "email": email }));
        api.call(Method::POST, "/unsubscribe", None, &new_ip(), body)
            .await
            .0
    };
    assert_eq!(shown().await, json!(false), "off until they say yes");
    assert_eq!(lists(&m.email).await, (false, false));

    let (status, _) = api
        .by(&m, Method::PUT, "/account/marketing", on(true))
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(shown().await, json!(true));
    assert_eq!(lists(&m.email).await, (true, false));

    // The page in the email, with no account; capitals and spaces are the same address
    let typed = format!(" {} ", m.email.to_uppercase());
    assert_eq!(stop(&typed).await, StatusCode::NO_CONTENT);
    assert_eq!(shown().await, json!(false));
    assert_eq!(lists(&m.email).await, (false, true));
    // Yes again, then off with the switch
    api.by(&m, Method::PUT, "/account/marketing", on(true))
        .await;
    assert_eq!(lists(&m.email).await, (true, false));
    api.by(&m, Method::PUT, "/account/marketing", on(false))
        .await;
    assert_eq!(lists(&m.email).await, (false, true));

    // Someone who never had an account, twice
    let gym = format!("gym-{}@test.invalid", unique());
    for _ in 0..2 {
        assert_eq!(stop(&gym).await, StatusCode::NO_CONTENT);
    }
    assert_eq!(lists(&gym).await, (false, true));
    assert_eq!(stop("not an email").await, StatusCode::BAD_REQUEST);
}

// The box at sign-up counts once the address is confirmed by its link. A reset or a Google sign-in may
// be the address's real owner, so there the yes goes
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_yes_at_sign_up_counts_only_from_the_addresss_owner() {
    let api = api().await;
    let mut db = connect(&api.state).await.unwrap();
    let sign_up = async |marketing: Value| {
        let (email, ip) = (format!("news-{}@test.invalid", unique()), new_ip());
        let mut body = json!({ "firstName": "Ana", "lastName": "Lima", "email": email,
            "password": PASSWORD, "birthDate": "1990-05-17" });
        if !marketing.is_null() {
            body["marketing"] = marketing;
        }
        let (status, text) = api
            .call(Method::POST, "/auth/register", None, &ip, Some(body))
            .await;
        assert_eq!(status, StatusCode::OK, "{text}");
        (api.user_id(&email).await.unwrap(), email, ip)
    };
    let said_yes = "SELECT COUNT(*) FROM dbo.Users WHERE Id = @P1 AND MarketingOptInAt IS NOT NULL";
    for (box_, yes) in [(Value::Null, 0), (json!(false), 0), (json!(true), 1)] {
        let (id, _, ip) = sign_up(box_).await;
        let link = make_verify_token(id, &api.state.jwt_secret).unwrap();
        let body = Some(json!({ "token": link }));
        api.call(Method::POST, "/auth/verify", None, &ip, body)
            .await;
        assert_eq!(count_rows(&mut db, said_yes, &[&id]).await.unwrap(), yes);
    }

    // Not confirmed yet: not on the list
    let admin = api.member().await;
    api.grant(&admin, "IsAdmin").await;
    let (id, email, ip) = sign_up(json!(true)).await;
    let (_, all) = api.by(&admin, Method::GET, "/admin/marketing", None).await;
    assert!(!all["optedIn"].to_string().contains(&email));

    let reset = async |id: i32, email: &str, ip: &str| {
        let mut db = connect(&api.state).await.unwrap();
        let hash: String = one_row(
            &mut db,
            "SELECT PasswordHash FROM dbo.Users WHERE Id = @P1",
            &[&id],
        )
        .await
        .unwrap()
        .and_then(|r| r.get::<&str, _>(0).map(String::from))
        .unwrap();
        let token = make_self_reset_token(id, &api.state.jwt_secret, email, &hash).unwrap();
        let body = Some(json!({ "token": token, "password": "fresh-Lantern-orbit-42!" }));
        let (status, text) = api.call(Method::POST, "/auth/reset", None, ip, body).await;
        assert_eq!(status, StatusCode::OK, "{text}");
    };
    reset(id, &email, &ip).await;
    assert_eq!(count_rows(&mut db, said_yes, &[&id]).await.unwrap(), 0);

    // A confirmed member's reset leaves their choice alone
    let m = api.member().await;
    let on = Some(json!({ "on": true }));
    api.by(&m, Method::PUT, "/account/marketing", on).await;
    reset(m.id, &m.email, &m.ip).await;
    assert_eq!(count_rows(&mut db, said_yes, &[&m.id]).await.unwrap(), 1);
}

// Sign in with Apple or Google looks up the account with its email once. If the email moves to another
// account before the link is saved (Apple's code swap takes a moment), that account's password doesn't
// pass for the first, and neither account gets the link
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_sign_in_links_only_the_account_it_checked() {
    let api = api().await;
    let (m, n) = (api.member().await, api.member().await);
    let address = m.email.clone();
    let mut db = connect(&api.state).await.unwrap();
    let looked_up = owner_of(&mut db, &address).await.unwrap();
    api.set_email(m.id, &format!("moved-{}@test.invalid", unique()))
        .await;
    api.set_email(n.id, &address).await;

    let ip = n.ip.parse().unwrap();
    let password = Some(PASSWORD.to_string()); // N's, which is right for N
    let refused = check_link_password(&mut db, looked_up.as_ref(), &address, password, ip)
        .await
        .unwrap_err();
    assert_eq!(refused.0, StatusCode::BAD_REQUEST, "{}", refused.1);
    let subject = format!("g-{}", unique());
    let refused = link_or_create(
        &api.state,
        &mut db,
        "google",
        &subject,
        &address,
        looked_up.as_ref(),
        (None, None),
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(refused.0, StatusCode::BAD_REQUEST, "{}", refused.1);
    let links = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.UserLogins WHERE Subject = @P1",
        &[&subject],
    )
    .await
    .unwrap();
    assert_eq!(links, 0);
}

// What's new: an admin posts it, a member who joined before sees it on GET /account until they close
// it, a member who joins after never does, and taking it down hides it. What's coming up: every member
// reads the list, only admins change it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn admins_post_whats_new_and_whats_coming_up() {
    let api = api().await;
    let (admin, member) = (api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let announcement =
        async |m: &Member| api.by(m, Method::GET, "/account", None).await.1["announcement"].clone();

    let post = json!({ "title": " Log food in grams ", "body": "Foods have a serving size now." });
    for (method, path, body) in [
        (Method::GET, "/admin/announcement", None),
        (Method::POST, "/admin/announcement", Some(post.clone())),
        (Method::DELETE, "/admin/announcement", None),
        (Method::POST, "/admin/upcoming", Some(post.clone())),
        (Method::DELETE, "/admin/upcoming/1", None),
    ] {
        let (status, _) = api.by(&member, method, path, body).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
    }
    let (status, _) = api
        .by(
            &admin,
            Method::POST,
            "/admin/announcement",
            Some(json!({ "title": "x", "body": " " })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "empty text");

    let (status, made) = api
        .by(&admin, Method::POST, "/admin/announcement", Some(post))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{made}");
    assert_eq!(made["title"], "Log food in grams");
    assert!(made["postedAt"].is_string(), "{made}");
    let id = made["id"].as_i64().unwrap();
    assert_eq!(
        api.by(&admin, Method::GET, "/admin/announcement", None)
            .await
            .1["id"],
        id
    );
    assert_eq!(
        announcement(&member).await,
        json!({ "id": id, "title": "Log food in grams", "body": "Foods have a serving size now." })
    );
    let joined_after = api.member().await;
    assert_eq!(
        announcement(&joined_after).await,
        Value::Null,
        "joined after it"
    );

    let (status, _) = api
        .by(
            &member,
            Method::PUT,
            "/account/announcement",
            Some(json!({ "id": id })),
        )
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(announcement(&member).await, Value::Null, "closed");
    // An old phone sending an older one doesn't bring it back
    api.by(
        &member,
        Method::PUT,
        "/account/announcement",
        Some(json!({ "id": id - 1 })),
    )
    .await;
    assert_eq!(announcement(&member).await, Value::Null);

    // A new one replaces it, and shows to the member who closed the old one; taking it down hides it
    let (_, newer) = api
        .by(
            &admin,
            Method::POST,
            "/admin/announcement",
            Some(json!({ "title": "Water", "body": "Track water." })),
        )
        .await;
    assert_eq!(announcement(&member).await["id"], newer["id"]);
    let (status, _) = api
        .by(&admin, Method::DELETE, "/admin/announcement", None)
        .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    assert_eq!(announcement(&member).await, Value::Null, "taken down");
    assert_eq!(
        api.by(&admin, Method::GET, "/admin/announcement", None)
            .await
            .1,
        Value::Null
    );

    let title = format!("Apple Health {}", unique());
    let (status, item) = api
        .by(
            &admin,
            Method::POST,
            "/admin/upcoming",
            Some(json!({ "title": title, "body": "Soon." })),
        )
        .await;
    assert_eq!(status, StatusCode::CREATED, "{item}");
    let listed = |list: &Value| {
        list.as_array()
            .unwrap()
            .iter()
            .any(|i| i["id"] == item["id"])
    };
    let (status, list) = api.by(&member, Method::GET, "/upcoming", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(listed(&list), "{list}");
    let path = format!("/admin/upcoming/{}", item["id"]);
    assert_eq!(
        api.by(&admin, Method::DELETE, &path, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.by(&admin, Method::DELETE, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert!(!listed(
        &api.by(&member, Method::GET, "/upcoming", None).await.1
    ));
}

// A weigh-in typed wrong can be taken out, by its own member only
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_weigh_in_can_be_removed_by_its_member() {
    let api = api().await;
    let (m, other) = (api.member().await, api.member().await);
    let day = Day::today().to_string();
    let body = json!({ "date": day, "kg": 47.2 });
    let (status, text) = api.by(&m, Method::PUT, "/me/weights", Some(body)).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let path = format!("/me/weights/{day}");
    assert_eq!(
        api.by(&other, Method::DELETE, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        api.by(&m, Method::DELETE, &path, None).await.0,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.by(&m, Method::GET, "/me/weights", None).await.1,
        json!([])
    );
    assert_eq!(
        api.by(&m, Method::DELETE, &path, None).await.0,
        StatusCode::NOT_FOUND
    );
}

// Someone who joined with Google is asked their date of birth once; under 16 is refused; deleting
// their health data doesn't ask again. Someone who gave it at sign-up is never asked
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_date_of_birth_is_asked_once_of_a_member_who_never_gave_one() {
    let api = api().await;
    let email = format!("google-{}@test.invalid", unique());
    let m = api
        .google_member(&format!("sub-{}", unique()), &email)
        .await;
    let checked = async || api.by(&m, Method::GET, "/account", None).await.1["ageChecked"].clone();
    assert_eq!(checked().await, false);
    let answer = async |d: String| {
        api.by(
            &m,
            Method::PUT,
            "/account/birth-date",
            Some(json!({ "birthDate": d })),
        )
        .await
    };
    let ten = Day(Day::today().0 - 10.years());
    let (status, text) = answer(ten.to_string()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.to_string().contains("16 or over"), "{text}");
    assert_eq!(checked().await, false);
    assert_eq!(answer("1996-05-17".into()).await.0, StatusCode::NO_CONTENT);
    assert_eq!(checked().await, true);
    let (_, health) = api.by(&m, Method::GET, "/me/health", None).await;
    assert_eq!(health["birthDate"], "1996-05-17", "for the calorie target");
    api.by(&m, Method::DELETE, "/me/health", None).await;
    assert_eq!(checked().await, true, "not asked again");

    // A date already on the profile counts, whichever way it got there
    let old = api.member().await;
    let account = async || api.by(&old, Method::GET, "/account", None).await.1;
    assert_eq!(account().await["ageChecked"], false);
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, old.id).await.unwrap();
    db.execute(
        "INSERT INTO dbo.Profiles (UserId, BirthDate) VALUES (@P1, '1990-01-01')",
        &[&old.id],
    )
    .await
    .unwrap();
    assert_eq!(account().await["ageChecked"], true);

    // One from the calorie form that makes them under 16 doesn't: they're asked, like anyone else
    let young = api.member().await;
    let account = async || api.by(&young, Method::GET, "/account", None).await.1;
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, young.id).await.unwrap();
    db.execute(
        "INSERT INTO dbo.Profiles (UserId, BirthDate) VALUES (@P1, @P2)",
        &[&young.id, &ten],
    )
    .await
    .unwrap();
    assert_eq!(account().await["ageChecked"], false);
    // And the form refuses it now, as sign-up does
    let form = async |d: String| {
        let body = json!({ "goal": "maintain", "birthDate": d });
        api.by(&young, Method::PUT, "/me/health", Some(body)).await
    };
    let (status, text) = form(ten.to_string()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.to_string().contains("16 or over"), "{text}");
    assert_eq!(form("1996-05-17".into()).await.0, StatusCode::NO_CONTENT);
    assert_eq!(account().await["ageChecked"], true);
}

// The app offers Reactivate on this answer. Only for the right password, so a stranger can't learn who left
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_deactivated_member_is_told_so_at_login() {
    let api = api().await;
    let m = api.member().await;
    let password = json!({ "password": PASSWORD });
    let (status, text) = api
        .by(&m, Method::DELETE, "/auth/delete", Some(password))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let res = api.login(&m.email, PASSWORD, &m.ip, false).await;
    assert_eq!(res.status(), StatusCode::FORBIDDEN);
    let text = res.text().await.unwrap();
    assert!(text.contains("deactivated"), "{text}");
    let guess = api
        .login(&m.email, "wrong-Password-guess-1", &m.ip, false)
        .await;
    assert_eq!(guess.status(), StatusCode::UNAUTHORIZED);
}

// Forgot password works for a deactivated member too, and tells them how to get back in
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_deactivated_member_who_forgot_their_password_can_get_back_in() {
    let api = api().await;
    let m = api.member().await;
    let password = json!({ "password": PASSWORD });
    let (status, text) = api
        .by(&m, Method::DELETE, "/auth/delete", Some(password))
        .await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let forgot = json!({ "email": m.email });
    let (status, _) = api
        .call(Method::POST, "/auth/forgot", None, &m.ip, Some(forgot))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert!(api.mailed(&m.email, "tap Reactivate account").await);
    // An active member's email doesn't mention it
    let active = api.member().await;
    let forgot = json!({ "email": active.email });
    api.call(Method::POST, "/auth/forgot", None, &active.ip, Some(forgot))
        .await;
    assert!(api.mailed(&active.email, "Choose a new password").await);
    assert!(
        !api.mail
            .lock()
            .unwrap()
            .iter()
            .any(|mail| mail.contains(&active.email) && mail.contains("deactivated"))
    );
}

// A sign-up never confirmed goes after 30 days, wrong passwords tried on it and all. One confirmed, a
// newer one, and one that was logged in to all stay
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn sign_ups_never_confirmed_are_deleted_after_30_days() {
    let api = api().await;
    let mut db = connect(&api.state).await.unwrap();
    let mut add = async |name: &str, days: i32, confirmed: bool, event: &str| {
        let email = format!("{name}-{}@test.invalid", unique());
        db.execute(
            "INSERT INTO dbo.Users (Email, PasswordHash, EmailVerified, CreatedAt)
             VALUES (@P1, N'x', @P2, DATEADD(DAY, -@P3, SYSUTCDATETIME()));
             INSERT INTO dbo.Events (UserId, Kind) VALUES (SCOPE_IDENTITY(), @P4)",
            &[&email, &confirmed, &days, &event],
        )
        .await
        .unwrap();
        email
    };
    let old = add("old", 31, false, "login_failed").await;
    let kept = [
        add("newer", 29, false, "login_failed").await,
        add("confirmed", 31, true, "login_failed").await,
        add("used", 31, false, "login").await,
    ];
    let id = api.user_id(&old).await.unwrap();
    batch(&mut db, "EXEC dbo.ExpireSignUps").await.unwrap();
    assert_eq!(api.user_id(&old).await, None);
    for email in kept {
        assert!(api.user_id(&email).await.is_some(), "{email}");
    }
    // Its link, opened too late, says so rather than "Email confirmed"
    let link = make_verify_token(id, &api.state.jwt_secret).unwrap();
    let (status, text) = api
        .call(
            Method::POST,
            "/auth/verify",
            None,
            &new_ip(),
            Some(json!({ "token": link })),
        )
        .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(text.to_string().contains("send a new one"), "{text}");
}

// An admin sees how many members' routines a library exercise is in before deleting it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_admin_sees_how_many_routines_an_exercise_is_in() {
    let api = api().await;
    let (admin, a, b) = (api.member().await, api.member().await, api.member().await);
    api.grant(&admin, "IsAdmin").await;
    let name = format!("Shared {}", unique());
    let body = json!({ "name": name, "primaryMuscles": ["chest"], "secondaryMuscles": [] });
    let (status, text) = api
        .by(&admin, Method::POST, "/admin/exercises", Some(body))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    let (_, list) = api.by(&a, Method::GET, "/exercises", None).await;
    let id = list
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["name"] == name.as_str())
        .unwrap()["id"]
        .clone();
    // Twice in one routine is still one routine
    let routine = json!({ "name": "Push", "exercises": [
        { "exerciseId": id, "sets": 3 }, { "exerciseId": id, "sets": 3 } ] });
    for m in [&a, &b] {
        let (status, text) = api
            .by(m, Method::POST, "/routines", Some(routine.clone()))
            .await;
        assert_eq!(status, StatusCode::CREATED, "{text}");
    }
    let path = format!("/admin/exercises/{id}/routines");
    assert_eq!(
        api.by(&admin, Method::GET, &path, None).await.1,
        json!({ "routines": 2 })
    );
    assert_eq!(
        api.by(&a, Method::GET, &path, None).await.0,
        StatusCode::FORBIDDEN
    );
    api.by(
        &admin,
        Method::DELETE,
        &format!("/admin/exercises/{id}"),
        None,
    )
    .await;
}

// Money taken back is emailed to the owner, not only logged
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_dispute_is_emailed_to_the_owner() {
    let api = api().await;
    let charge = format!("ch_{}", unique());
    let body = json!({ "type": "charge.dispute.created",
        "data": { "object": { "id": "dp_1", "charge": charge } } })
    .to_string();
    let now = Timestamp::now().as_second();
    let signed = crate::stripe::sign(now, body.as_bytes(), &api.state.stripe_webhook_secret);
    let res = api
        .http
        .post(format!("{}/stripe/webhook", api.base))
        .header("stripe-signature", format!("t={now},v1={signed}"))
        .header("x-forwarded-for", new_ip())
        .body(body)
        .send()
        .await
        .unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert!(api.mailed("support@test.invalid", &charge).await);
}

// A pretend push service on a spare port. It keeps what it's sent, by address, and answers 410 to an
// address starting with /gone, as the real ones do for a browser that took its permission back
type Posts = Arc<Mutex<Vec<(String, axum::http::HeaderMap, Vec<u8>)>>>;
async fn fake_push_service() -> (String, Posts) {
    let posts = Posts::default();
    let kept = posts.clone();
    let app = axum::Router::new().fallback(
        move |uri: axum::http::Uri, headers: axum::http::HeaderMap, body: axum::body::Bytes| {
            let path = uri.path().to_string();
            let status = if path.starts_with("/gone") {
                StatusCode::GONE
            } else {
                StatusCode::CREATED
            };
            kept.lock().unwrap().push((path, headers, body.to_vec()));
            std::future::ready(status)
        },
    );
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await });
    (base, posts)
}

// A phone that said yes, put straight in the table: the API itself takes only real push services
async fn add_phone(api: &Api, m: &Member, endpoint: &str) -> p256::SecretKey {
    let (own, p256dh) = phone();
    connect(&api.state)
        .await
        .unwrap()
        .execute(
            "INSERT INTO dbo.PushDevices (UserId, SessionVersion, Endpoint, P256dh, Auth)
             SELECT Id, SessionVersion, @P2, @P3, @P4 FROM dbo.Users WHERE Id = @P1",
            &[&m.id, &format!("{endpoint}/{}", m.id), &p256dh, &AUTH],
        )
        .await
        .unwrap();
    own
}

async fn phones(api: &Api, m: &Member) -> i32 {
    let mut db = connect(&api.state).await.unwrap();
    let count = "SELECT COUNT(*) FROM dbo.PushDevices WHERE UserId = @P1";
    count_rows(&mut db, count, &[&m.id]).await.unwrap()
}

// Longer than PAUSE in push.rs, with room for a slow test machine
const ANNOUNCED: std::time::Duration = std::time::Duration::from_secs(5);

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_message_notifies_the_other_ones_phone_and_never_says_what_it_says() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let at = format!("/chats/{link}/messages");
    let (service, posts) = fake_push_service().await;
    let own = add_phone(&api, &sam, &format!("{service}/sam")).await;
    add_phone(&api, &sam, &format!("{service}/gone")).await;
    add_phone(&api, &pt, &format!("{service}/pt")).await;

    // Two in a row are one notification, on the client's phones and not on the PT's own
    let first = note("Bench 82.5 today");
    api.by(&pt, Method::POST, &at, first.clone()).await;
    api.by(&pt, Method::POST, &at, note("Then rest")).await;
    tokio::time::sleep(ANNOUNCED).await;
    let mut sent = std::mem::take(&mut *posts.lock().unwrap());
    sent.sort_by(|a, b| a.0.cmp(&b.0));
    let to: Vec<_> = sent.iter().map(|(path, ..)| path.clone()).collect();
    assert_eq!(
        to,
        [format!("/gone/{}", sam.id), format!("/sam/{}", sam.id)]
    );
    let (_, headers, body) = &sent[1];
    assert_eq!(headers["content-encoding"], "aes128gcm");
    assert_eq!(headers["topic"], format!("chat-{link}").as_str());
    assert_eq!(headers["ttl"], "86400");
    assert!(
        headers["authorization"]
            .to_str()
            .unwrap()
            .starts_with("vapid t=")
    );
    // All of it, so nothing of the message can be in there
    assert_eq!(
        open(&own, body),
        json!({ "title": "2 new messages from Test", "body": "Tap to read it", "chat": link, "page": "coach", "unread": 2 })
    );
    assert_eq!(
        phones(&api, &sam).await,
        1,
        "the one that's gone is forgotten"
    );

    // Sent again by a phone that never heard the answer: the same message, so no second notification.
    // Nor for one that's read, or deleted, straight away
    api.by(&pt, Method::POST, &at, first).await;
    let (_, read) = api.by(&pt, Method::POST, &at, note("Read at once")).await;
    let up_to = Some(json!({ "upTo": read["id"] }));
    api.by(&sam, Method::PUT, &format!("/chats/{link}/read"), up_to)
        .await;
    let (_, wrong) = api.by(&pt, Method::POST, &at, note("Oops")).await;
    let wrong = format!("{at}/{}", wrong["id"]);
    api.by(&pt, Method::DELETE, &wrong, None).await;
    // The client's answer reaches the PT, by name, and opens their Clients page
    api.by(&sam, Method::POST, &at, note("Will do")).await;
    tokio::time::sleep(ANNOUNCED).await;
    let sent = std::mem::take(&mut *posts.lock().unwrap());
    let to: Vec<_> = sent.iter().map(|(path, ..)| path.clone()).collect();
    assert_eq!(to, [format!("/pt/{}", pt.id)]);

    // Logged out: nothing more on that phone, though its row is still there
    api.by(&sam, Method::POST, "/auth/logout", None).await;
    assert_eq!(phones(&api, &sam).await, 1);
    api.by(&pt, Method::POST, &at, note("Are you there?")).await;
    tokio::time::sleep(ANNOUNCED).await;
    assert_eq!(posts.lock().unwrap().len(), 0);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_browser_gets_only_the_notifications_of_who_is_logged_in_there() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let (_, key) = api.by(&a, Method::GET, "/me/push", None).await;
    assert_eq!(key["key"].as_str().unwrap().len(), 87, "65 bytes: {key}");
    let (_, p256dh) = phone();
    let device = |endpoint: &str, auth: &str| {
        Some(json!({ "endpoint": endpoint, "expirationTime": null,
            "keys": { "p256dh": p256dh, "auth": auth } }))
    };
    let real = format!("https://web.push.apple.com/{}", unique());

    for (endpoint, auth) in [
        ("http://127.0.0.1:1433/", AUTH),
        ("https://example.com/push", AUTH),
        (real.as_str(), "short"),
    ] {
        let body = device(endpoint, auth);
        let (status, text) = api.by(&a, Method::POST, "/me/push", body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{endpoint}: {text}");
    }
    let add = async |m: &Member, endpoint: &str| {
        api.by(m, Method::POST, "/me/push", device(endpoint, AUTH))
            .await
    };
    let remove = |m| {
        api.by(
            m,
            Method::DELETE,
            "/me/push",
            Some(json!({ "endpoint": real })),
        )
    };

    // Asked each time the app opens, and still one
    for _ in 0..2 {
        assert_eq!(add(&a, &real).await.0, StatusCode::NO_CONTENT);
    }
    assert_eq!(phones(&api, &a).await, 1);
    // Someone else can't turn it off, but logging in there makes it theirs
    remove(&b).await;
    assert_eq!(phones(&api, &a).await, 1);
    add(&b, &real).await;
    assert_eq!((phones(&api, &a).await, phones(&api, &b).await), (0, 1));
    assert_eq!(remove(&b).await.0, StatusCode::NO_CONTENT);
    assert_eq!(phones(&api, &b).await, 0);

    // Only the 10 newest are kept
    for n in 0..12 {
        add(&a, &format!("{real}-{n}")).await;
    }
    assert_eq!(phones(&api, &a).await, 10);
    let res = api.http.get(format!("{}/me/push", api.base)).send();
    assert_eq!(res.await.unwrap().status(), StatusCode::UNAUTHORIZED);
}

fn draft(client_id: &str, version: i32, body: &str) -> Value {
    json!({ "clientId": client_id, "version": version, "body": body })
}

// What GET /me/draft answers a device holding `have`
async fn draft_of(api: &Api, m: &Member, have: &str) -> Value {
    let (status, found) = api
        .by(m, Method::GET, &format!("/me/draft?have={have}"), None)
        .await;
    assert_eq!(status, StatusCode::OK, "{found}");
    found
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_workout_in_progress_is_carried_on_on_another_device() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let id = client_id();
    let nothing = json!({ "draft": null, "finished": false, "discarded": false });
    assert_eq!(draft_of(&api, &a, "").await, nothing);
    let put = async |m: &Member, id: &str, version: i32, body: &str| {
        api.by(m, Method::PUT, "/me/draft", Some(draft(id, version, body)))
            .await
    };

    // Started on the phone, one set ticked on the iPad
    let (status, saved) = put(&a, &id, 0, r#"{"sets":4}"#).await;
    assert_eq!((status, &saved["version"]), (StatusCode::OK, &json!(1)));
    let (_, saved) = put(&a, &id, 1, r#"{"sets":5}"#).await;
    assert_eq!(saved["version"], 2);
    // The phone hasn't seen that yet: refused, not saved over it. Nor is another workout
    for (other, version) in [(id.clone(), 1), (id.clone(), 0), (client_id(), 0)] {
        let (status, _) = put(&a, &other, version, r#"{"sets":0}"#).await;
        assert_eq!(status, StatusCode::CONFLICT, "from version {version}");
    }
    let found = draft_of(&api, &a, &id).await;
    assert_eq!(found["draft"], draft(&id, 2, r#"{"sets":5}"#));
    // Nobody else sees it, saves over it or throws it away
    assert_eq!(draft_of(&api, &b, &id).await, nothing);
    let discard = async |m: &Member, id: &str| {
        let path = format!("/me/draft/{id}");
        api.by(m, Method::DELETE, &path, None).await
    };
    discard(&b, &id).await;
    assert_eq!(put(&b, &id, 2, "{}").await.0, StatusCode::CONFLICT);
    assert_eq!(draft_of(&api, &a, &id).await, found);

    // Discarded: the other device is told, and can't bring it back
    assert_eq!(discard(&a, &id).await.0, StatusCode::NO_CONTENT);
    assert_eq!(
        draft_of(&api, &a, &id).await,
        json!({ "draft": null, "finished": false, "discarded": true })
    );
    for version in [0, 2] {
        assert_eq!(put(&a, &id, version, "{}").await.0, StatusCode::CONFLICT);
    }
    // One the server never had isn't "discarded": the device keeps it
    assert_eq!(draft_of(&api, &a, &client_id()).await, nothing);

    // The next one takes its place, and is gone once it's finished
    let next = client_id();
    assert_eq!(put(&a, &next, 0, "{}").await.0, StatusCode::OK);
    let press = api.own_exercise(&a, "Draft press").await;
    let (status, text) = api
        .by(&a, Method::POST, "/workouts", Some(workout(&next, press)))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{text}");
    assert_eq!(
        draft_of(&api, &a, &next).await,
        json!({ "draft": null, "finished": true, "discarded": false })
    );
    // A save that was still on its way can't bring it back either
    for version in [0, 1] {
        assert_eq!(put(&a, &next, version, "{}").await.0, StatusCode::CONFLICT);
    }
    assert_eq!(put(&a, &client_id(), 0, "{}").await.0, StatusCode::OK);

    let (status, _) = put(&a, "not-an-id", 0, "{}").await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = put(&a, &client_id(), 0, &"x".repeat(100_001)).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
}

// A goal weight is its member's own: saving the calorie answers, as an app from before it does, leaves
// it alone, their PT never sees it, and "Delete my health data" clears it
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_goal_weight_is_kept_apart_from_the_calorie_answers() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let goal = async || api.by(&sam, Method::GET, "/me/goal-weight", None).await.1;
    let set = async |kg: Value| {
        let body = Some(json!({ "kg": kg }));
        api.by(&sam, Method::PUT, "/me/goal-weight", body).await.0
    };
    assert_eq!(goal().await, json!({ "kg": null }));
    assert_eq!(set(json!(72.5)).await, StatusCode::NO_CONTENT);
    for bad in [json!(19), json!(501)] {
        assert_eq!(set(bad).await, StatusCode::BAD_REQUEST);
    }
    let answers = Some(json!({ "goal": "lose", "heightCm": 180.0 }));
    api.by(&sam, Method::PUT, "/me/health", answers).await;
    let targets = format!("/coach/clients/{link}/targets");
    let kcal = Some(json!({ "goal": "lose", "kcalTarget": 2000 }));
    api.by(&pt, Method::PUT, &targets, kcal).await;
    assert_eq!(goal().await, json!({ "kg": 72.5 }));
    let (_, seen) = api.by(&pt, Method::GET, &targets, None).await;
    assert!(!seen.to_string().contains("72.5"), "{seen}");

    assert_eq!(set(Value::Null).await, StatusCode::NO_CONTENT);
    assert_eq!(goal().await, json!({ "kg": null }));
    set(json!(72.5)).await;
    api.by(&sam, Method::DELETE, "/me/health", None).await;
    assert_eq!(goal().await, json!({ "kg": null }));
}

// Makes the member's reminders due now, so send_due sends them
async fn reminders_due(api: &Api, m: &Member, ago_minutes: i32) {
    connect(&api.state)
        .await
        .unwrap()
        .execute(
            "UPDATE dbo.Reminders SET NextAt = DATEADD(MINUTE, -@P2, SYSUTCDATETIME()) WHERE UserId = @P1",
            &[&m.id, &ago_minutes],
        )
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_reminder_goes_once_and_not_to_someone_who_has_done_it() {
    let api = api().await;
    let (a, b) = (api.member().await, api.member().await);
    let save =
        async |m: &Member, body: Value| api.by(m, Method::PUT, "/me/reminders", Some(body)).await.0;
    let both = json!({ "zone": "Australia/Sydney", "lb": true,
        "train": { "days": "1234567", "hour": 18 }, "weigh": { "hour": 7 } });
    for (field, bad) in [
        ("zone", json!("Mars/Olympus")),
        ("train", json!({ "days": "", "hour": 18 })),
        ("train", json!({ "days": "531", "hour": 18 })),
        ("train", json!({ "days": "18", "hour": 18 })),
        ("weigh", json!({ "hour": 24 })),
    ] {
        let mut body = both.clone();
        body[field] = bad;
        assert_eq!(save(&a, body).await, StatusCode::BAD_REQUEST, "{field}");
    }
    assert_eq!(save(&a, both.clone()).await, StatusCode::NO_CONTENT);
    assert_eq!(
        api.by(&a, Method::GET, "/me/reminders", None).await.1,
        json!({ "train": { "days": "1234567", "hour": 18 }, "weigh": { "hour": 7 } })
    );
    let off = json!({ "train": null, "weigh": null });
    assert_eq!(api.by(&b, Method::GET, "/me/reminders", None).await.1, off);

    let press = api.own_exercise(&a, "Reminded press").await;
    let pull = Some(routine_of("Pull day", press));
    api.by(&a, Method::POST, "/routines", pull).await;
    let yesterday = Day::today().plus(-2);
    let kg = Some(json!({ "date": yesterday.to_string(), "kg": 74.2 }));
    api.by(&a, Method::PUT, "/me/weights", kg).await;
    let (service, posts) = fake_push_service().await;
    let own = add_phone(&api, &a, &format!("{service}/a")).await;

    // Three API processes looking at the same moment
    reminders_due(&api, &a, 1).await;
    let due = crate::reminders::send_due;
    let (x, y, z) = tokio::join!(due(&api.state), due(&api.state), due(&api.state));
    assert!(x.is_ok() && y.is_ok() && z.is_ok());
    tokio::time::sleep(ANNOUNCED).await;
    let mut sent = std::mem::take(&mut *posts.lock().unwrap());
    sent.sort_by_key(|(_, headers, _)| headers["topic"].to_str().unwrap().to_string());
    let said: Vec<_> = sent.iter().map(|(.., body)| open(&own, body)).collect();
    assert_eq!(
        said,
        [
            json!({ "title": "Time to train", "body": "Pull day is next. 1 exercise.", "remind": "train" }),
            json!({ "title": "Time to weigh in", "body": "Your last one was 163.6 lb.", "remind": "weigh" }),
        ]
    );
    for (_, headers, _) in &sent {
        assert_eq!(
            headers["ttl"], "3600",
            "no use to a phone switched on tomorrow"
        );
    }

    let quiet = async |why: &str| {
        due(&api.state).await.unwrap();
        tokio::time::sleep(ANNOUNCED).await;
        assert_eq!(posts.lock().unwrap().len(), 0, "{why}");
    };
    quiet("each has moved on to its next time").await;
    reminders_due(&api, &a, 120).await;
    quiet("two hours late is no use to anyone").await;
    // Done today, in the member's own time zone
    let done = Some(workout(&client_id(), press));
    api.by(&a, Method::POST, "/workouts", done).await;

    let today = Moment::now().0.in_tz("Australia/Sydney").unwrap().date();
    let kg = Some(json!({ "date": today.to_string(), "kg": 74.0 }));
    api.by(&a, Method::PUT, "/me/weights", kg).await;
    reminders_due(&api, &a, 1).await;
    quiet("trained and weighed in already").await;

    assert_eq!(
        save(&a, json!({ "zone": "UTC", "weigh": { "hour": 7 } })).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        api.by(&a, Method::GET, "/me/reminders", None).await.1,
        json!({ "train": null, "weigh": { "hour": 7 } })
    );
}

// Answers follow the app that asks (X-Language). What's sent to a member follows the language saved on
// their account, whoever caused it: an admin or a PT whose own app is in English
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_member_is_answered_and_written_to_in_their_language() {
    let api = api().await;
    let (m, admin, pt) = (api.member().await, api.member().await, api.member().await);
    let asked_in = async |language: &str| {
        let wrong = json!({ "email": m.email, "password": "not-the-password" });
        let res = api
            .http
            .post(format!("{}/auth/login", api.base))
            .header("X-Forwarded-For", new_ip())
            .header("X-Language", language)
            .json(&wrong)
            .send()
            .await
            .unwrap();
        res.text().await.unwrap()
    };
    assert_eq!(asked_in("de").await, "E-Mail oder Passwort ist falsch.");
    assert_eq!(asked_in("xx").await, "Wrong email or password.");

    let pick = async |code: &str| {
        let body = Some(json!({ "language": code }));
        api.by(&m, Method::PUT, "/account/language", body).await.0
    };
    let saved = async || api.by(&m, Method::GET, "/account", None).await.1["language"].clone();
    assert_eq!(saved().await, Value::Null, "nobody has picked one yet");
    assert_eq!(pick("xx").await, StatusCode::BAD_REQUEST);
    assert_eq!(pick("de").await, StatusCode::NO_CONTENT);
    assert_eq!(saved().await, "de");

    api.grant(&admin, "IsAdmin").await;
    let link = format!("/admin/users/{}/reset-link", m.id);
    api.by(&admin, Method::POST, &link, None).await;
    assert!(api.mailed(&m.email, "Der Link gilt 15 Minuten.").await);

    let weigh = json!({ "zone": "UTC", "lb": false, "weigh": { "hour": 7 } });
    api.by(&m, Method::PUT, "/me/reminders", Some(weigh)).await;
    let before = Day::today().plus(-2);
    let kg = Some(json!({ "date": before.to_string(), "kg": 74.2 }));
    api.by(&m, Method::PUT, "/me/weights", kg).await;
    let (service, posts) = fake_push_service().await;
    let own = add_phone(&api, &m, &format!("{service}/m")).await;
    reminders_due(&api, &m, 1).await;
    crate::reminders::send_due(&api.state).await.unwrap();
    let chat = coached(&api, &pt, &m).await;
    let at = format!("/chats/{chat}/messages");
    api.by(&pt, Method::POST, &at, note("Hi")).await;
    tokio::time::sleep(ANNOUNCED).await;
    let sent = std::mem::take(&mut *posts.lock().unwrap());
    let said: Vec<_> = sent
        .iter()
        .map(|(.., body)| open(&own, body))
        .map(|n| (n["title"].clone(), n["body"].clone()))
        .collect();
    assert_eq!(
        said,
        [
            (
                json!("Zeit zum Wiegen"),
                json!("Beim letzten Mal waren es 74,2 kg.")
            ),
            (json!("Neue Nachricht von Test"), json!("Zum Lesen tippen")),
        ]
    );
}

// A time zone this version doesn't know (its name dropped in an update, say), or days nothing falls on:
// the member behind it still gets theirs, and the broken one is out of the way until tomorrow
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_reminder_that_cannot_be_read_does_not_stop_the_others() {
    let api = api().await;
    let (a, b, c) = (api.member().await, api.member().await, api.member().await);
    let (service, posts) = fake_push_service().await;
    let weigh = json!({ "zone": "UTC", "weigh": { "hour": 7 } });
    for m in [&a, &b, &c] {
        let body = Some(weigh.clone());
        api.by(m, Method::PUT, "/me/reminders", body).await;
        add_phone(&api, m, &service).await;
    }
    // Broken before they're due: the tests share a database, so another one's send_due may get to them
    let mut db = connect(&api.state).await.unwrap();
    db.execute(
        "UPDATE dbo.Reminders SET Zone = 'Mars/Olympus' WHERE UserId = @P1;
         UPDATE dbo.Reminders SET Days = '' WHERE UserId = @P2;",
        &[&a.id, &b.id],
    )
    .await
    .unwrap();
    // The broken ones came due first, so they're looked at first
    for (m, minutes) in [(&a, 30), (&b, 20), (&c, 1)] {
        reminders_due(&api, m, minutes).await;
    }
    crate::reminders::send_due(&api.state).await.unwrap();
    tokio::time::sleep(ANNOUNCED).await;
    let to: Vec<_> = posts.lock().unwrap().iter().map(|p| p.0.clone()).collect();
    assert_eq!(to, [format!("/{}", c.id)]);
    for m in [&a, &b] {
        let tomorrow = count_rows(
            &mut db,
            "SELECT COUNT(*) FROM dbo.Reminders WHERE UserId = @P1
             AND NextAt BETWEEN DATEADD(HOUR, 23, SYSUTCDATETIME()) AND DATEADD(HOUR, 25, SYSUTCDATETIME())",
            &[&m.id],
        )
        .await
        .unwrap();
        assert_eq!(tomorrow, 1, "tried again then");
    }
}

// A browser that only wants reminders gets no word of a message
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_phone_that_said_no_to_messages_only_gets_reminders() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let (service, posts) = fake_push_service().await;
    let own = add_phone(&api, &sam, &format!("{service}/sam")).await;
    connect(&api.state)
        .await
        .unwrap()
        .execute(
            "INSERT INTO dbo.PushDevices (UserId, SessionVersion, Endpoint, P256dh, Auth, Messages)
             SELECT UserId, SessionVersion, CONCAT(Endpoint, '-quiet'), P256dh, Auth, 0
             FROM dbo.PushDevices WHERE UserId = @P1;
             DELETE FROM dbo.PushDevices WHERE UserId = @P1 AND Messages = 1;",
            &[&sam.id],
        )
        .await
        .unwrap();
    let at = format!("/chats/{link}/messages");
    api.by(&pt, Method::POST, &at, note("Hello")).await;
    let weigh = Some(json!({ "zone": "UTC", "weigh": { "hour": 7 } }));
    api.by(&sam, Method::PUT, "/me/reminders", weigh).await;
    reminders_due(&api, &sam, 1).await;
    crate::reminders::send_due(&api.state).await.unwrap();
    tokio::time::sleep(ANNOUNCED).await;
    let sent = std::mem::take(&mut *posts.lock().unwrap());
    let said: Vec<_> = sent.iter().map(|(.., body)| open(&own, body)).collect();
    assert_eq!(
        said,
        [
            json!({ "title": "Time to weigh in", "body": "Tap to log your weight.", "remind": "weigh" })
        ]
    );
}

// The same workout finished on two devices, the second with sets the first never had: they're added to
// the one saved. The same Finish sent again adds nothing, not even a set taken out since
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_workout_finished_on_two_devices_keeps_the_sets_of_both() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Both press").await;
    let row = api.own_exercise(&a, "Both row").await;
    let id = client_id();
    let finish = |save_id: &str, exercises: Value| {
        let mut w = workout(&id, press);
        w["saveId"] = json!(save_id);
        w["exercises"] = exercises;
        Some(w)
    };
    let set = |kg: f64, reps: i32| json!({ "weightKg": kg, "reps": reps });
    let (phone, tablet) = (client_id(), client_id());
    let first = json!([{ "exerciseId": press, "sets": [set(60.0, 8)] }]);
    let (status, saved) = api
        .by(&a, Method::POST, "/workouts", finish(&phone, first.clone()))
        .await;
    assert_eq!(status, StatusCode::CREATED, "{saved}");
    let more = json!([
        { "exerciseId": press, "sets": [set(60.0, 8), set(60.0, 8), set(62.5, 6)] },
        { "exerciseId": row, "sets": [set(40.0, 10)] },
    ]);
    // Twice: its answer can get lost too
    for _ in 0..2 {
        let (status, both) = api
            .by(&a, Method::POST, "/workouts", finish(&tablet, more.clone()))
            .await;
        assert_eq!(status, StatusCode::OK, "{both}");
        assert_eq!((&both["id"], &both["sets"]), (&saved["id"], &json!(4)));
    }
    let path = format!("/workouts/{}", saved["id"]);
    let logged = async || -> Vec<(i64, Vec<(f64, i64)>)> {
        let (_, w) = api.by(&a, Method::GET, &path, None).await;
        let sets = |e: &Value| {
            let sets = e["sets"].as_array().unwrap().iter();
            sets.map(|s| (s["weightKg"].as_f64().unwrap(), s["reps"].as_i64().unwrap()))
                .collect()
        };
        let exercises = w["exercises"].as_array().unwrap().iter();
        exercises
            .map(|e| (e["exerciseId"].as_i64().unwrap(), sets(e)))
            .collect()
    };
    assert_eq!(
        logged().await,
        [
            (press.into(), vec![(60.0, 8), (60.0, 8), (62.5, 6)]),
            (row.into(), vec![(40.0, 10)])
        ]
    );
    let (_, history) = api.by(&a, Method::GET, "/workouts", None).await;
    assert_eq!(history.as_array().unwrap().len(), 1);

    let mut edited = workout(&id, press);
    edited["exercises"] = json!([{ "exerciseId": press, "sets": [set(65.0, 5)] }]);
    let (status, text) = api.by(&a, Method::PUT, &path, Some(edited)).await;
    assert_eq!(status, StatusCode::OK, "{text}");
    let (status, _) = api
        .by(&a, Method::POST, "/workouts", finish(&phone, first))
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        logged().await,
        [(press.into(), vec![(65.0, 5)])],
        "the edit stays"
    );
}

// The app's own retry and a browser's can land in the same instant: one is saved, and no copy gets a 500
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_workout_sent_many_times_at_once_is_saved_once_without_an_error() {
    let api = api().await;
    let a = api.member().await;
    let press = api.own_exercise(&a, "Rush press").await;
    let mut body = workout(&client_id(), press);
    body["saveId"] = json!(client_id());
    assert_eq!(race(&api, &a, "/workouts", |_| body.clone()).await, 1);
    let (_, history) = api.by(&a, Method::GET, "/workouts", None).await;
    assert_eq!(history.as_array().unwrap().len(), 1);
}

// Two devices each add to what the other did, where a total from one would undo the other's. The same
// tap sent again counts once
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn water_from_two_devices_adds_up() {
    let api = api().await;
    let a = api.member().await;
    let today = Day::today().to_string();
    let change = async |ml: i32, id: String| {
        let body = json!({ "date": today, "ml": ml, "clientId": id });
        api.by(&a, Method::POST, "/me/water", Some(body)).await
    };
    let total = |ml: i32| (StatusCode::OK, json!({ "date": today, "ml": ml }));
    // An app from before this still sets the total
    let body = json!({ "date": today, "ml": 1000 });
    api.by(&a, Method::PUT, "/me/water", Some(body)).await;
    let tap = client_id();
    assert_eq!(change(250, tap.clone()).await, total(1250));
    assert_eq!(change(250, tap).await, total(1250), "sent again");
    assert_eq!(
        change(250, client_id()).await,
        total(1500),
        "a second glass"
    );
    assert_eq!(change(-500, client_id()).await, total(1000));
    for (ml, id, why) in [
        (9_500, client_id(), "over a day's most"),
        (i32::MIN, client_id(), "no such amount"),
        (250, "x".into(), "not an id"),
    ] {
        assert_eq!(change(ml, id).await.0, StatusCode::BAD_REQUEST, "{why}");
    }
    assert_eq!(
        change(-2000, client_id()).await,
        total(0),
        "never below nothing"
    );

    // The first of a day, tapped on both at once
    let b = api.member().await;
    let send = |ml: i32| {
        let body = json!({ "date": today, "ml": ml, "clientId": client_id() });
        api.by(&b, Method::POST, "/me/water", Some(body))
    };
    let ((one, _), (two, _)) = tokio::join!(send(250), send(500));
    assert_eq!((one, two), (StatusCode::OK, StatusCode::OK));
    let (_, w) = api
        .by(&b, Method::GET, &format!("/me/water?date={today}"), None)
        .await;
    assert_eq!(w["ml"], 750);
}

// A lost answer makes the browser, or the member, send a routine again. It's kept once, and the free
// member whose last place it took isn't told they're at the limit
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn a_routine_sent_twice_is_kept_once() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let press = api.own_exercise(&sam, "Twice press").await;
    let mine = |n: usize| {
        let mut r = routine_of(&format!("Mine {n}"), press);
        r["clientId"] = json!(client_id());
        r
    };
    for n in 1..=3 {
        let routine = mine(n);
        for _ in 0..2 {
            let (status, text) = api
                .by(&sam, Method::POST, "/routines", Some(routine.clone()))
                .await;
            assert_eq!(status, StatusCode::CREATED, "{text}");
        }
    }
    let (status, _) = api.by(&sam, Method::POST, "/routines", Some(mine(4))).await;
    assert_eq!(
        status,
        StatusCode::FORBIDDEN,
        "a fourth is still one too many"
    );

    let link = coached(&api, &pt, &sam).await;
    let theirs = mine(5);
    let at = format!("/coach/clients/{link}/routines");
    assert_eq!(race(&api, &pt, &at, |_| theirs.clone()).await, 8);
    let (_, own) = api.by(&sam, Method::GET, "/routines", None).await;
    let names: Vec<_> = own.as_array().unwrap().iter().map(|r| &r["name"]).collect();
    assert_eq!(names, ["Mine 1", "Mine 2", "Mine 3", "Mine 5"]);
}

// The same for a meal copied from yesterday, a saved meal and a recipe
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn meals_and_recipes_sent_twice_are_kept_once() {
    let api = api().await;
    let a = api.member().await;
    api.grant(&a, "IsAdmin").await; // has Plus
    let today = Day::today().to_string();
    let food = |name: &str, kcal: i32| json!({ "name": name, "kcal": kcal, "proteinG": 9.0, "carbsG": 30.0, "fatG": 5.0 });
    let foods = json!([food("Oats", 300), food("Milk", 120)]);
    let day = format!("/me/food?date={today}");
    for (path, body, list, kept) in [
        (
            "/me/food/many",
            json!({ "date": today, "meal": "lunch", "foods": foods }),
            day.as_str(),
            2,
        ),
        (
            "/me/meals",
            json!({ "name": "Oats bowl", "foods": foods }),
            "/me/meals",
            1,
        ),
        (
            "/me/recipes",
            json!({ "name": "Oats bake", "servings": 2, "foods": foods }),
            "/me/recipes",
            1,
        ),
    ] {
        let mut body = body;
        body["clientId"] = json!(client_id());
        assert_eq!(race(&api, &a, path, |_| body.clone()).await, 1, "{path}");
        let (status, text) = api.by(&a, Method::POST, path, Some(body.clone())).await;
        assert_eq!(status, StatusCode::OK, "{path}: {text}");
        let (_, got) = api.by(&a, Method::GET, list, None).await;
        assert_eq!(got.as_array().unwrap().len(), kept, "{path}: {got}");
        // Not the same one: another tap, later
        body["clientId"] = json!(client_id());
        let (status, text) = api.by(&a, Method::POST, path, Some(body)).await;
        assert_eq!(status, StatusCode::CREATED, "{path}: {text}");
        let (_, got) = api.by(&a, Method::GET, list, None).await;
        assert_eq!(got.as_array().unwrap().len(), kept * 2, "{path}: {got}");
    }
}

// Saves under a cap run one at a time per member, without locking or waiting on another member's rows:
// that deadlocked two members saving at the same moment (a 500)
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn one_members_unfinished_save_doesnt_hold_up_anothers() {
    let api = api().await;
    // The next member after `a`: locking the gaps between a's rows reached their first one
    let a = api.member().await;
    let other = api.member().await;
    api.grant(&a, "IsAdmin").await; // has Plus
    let press = api.own_exercise(&a, "Unblocked press").await;
    let mut db = connect(&api.state).await.unwrap();
    set_user(&mut db, other.id).await.unwrap();
    batch(&mut db, "BEGIN TRANSACTION").await.unwrap();
    let foods =
        json!([{ "name": "Oats", "kcal": 300, "proteinG": 9.0, "carbsG": 30.0, "fatG": 5.0 }]);
    let meal = "INSERT INTO dbo.SavedMeals (UserId, Name) VALUES (@P1, N'Unfinished')";
    for (path, unfinished, body) in [
        ("/me/meals", meal, json!({ "name": "Bowl", "foods": foods })),
        (
            "/me/recipes",
            meal,
            json!({ "name": "Bake", "servings": 2, "foods": foods }),
        ),
        (
            "/routines",
            "INSERT INTO dbo.Routines (UserId, Name) VALUES (@P1, N'Unfinished')",
            json!({ "name": "Push", "exercises": [{ "exerciseId": press, "sets": 3 }] }),
        ),
    ] {
        db.execute(unfinished, &[&other.id]).await.unwrap();
        let save = api.by(&a, Method::POST, path, Some(body));
        let (status, text) = tokio::time::timeout(std::time::Duration::from_secs(5), save)
            .await
            .unwrap_or_else(|_| panic!("{path} waited on another member's save"));
        assert_eq!(status, StatusCode::CREATED, "{path}: {text}");
    }
}

// A calorie form left open while the PT set targets: saving the member's own answers keeps the PT's
// targets, and changing the targets there too is refused until they've seen the new ones
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_old_form_doesnt_undo_a_pts_targets() {
    let api = api().await;
    let (pt, sam) = (api.member().await, api.member().await);
    let link = coached(&api, &pt, &sam).await;
    let put = async |body: Value| api.by(&sam, Method::PUT, "/me/health", Some(body)).await;
    let health = async || api.by(&sam, Method::GET, "/me/health", None).await.1;
    let none = json!({ "goal": null, "kcalTarget": null });
    let first = json!({ "goal": "lose", "kcalTarget": 1800, "activity": 2, "was": none });
    let (status, text) = put(first.clone()).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let theirs = json!({ "goal": "bulk", "kcalTarget": 2600 });
    let at = format!("/coach/clients/{link}/targets");
    api.by(&pt, Method::PUT, &at, Some(theirs.clone())).await;

    let was = json!({ "goal": "lose", "kcalTarget": 1800 });
    let answers = json!({ "goal": "lose", "kcalTarget": 1800, "activity": 4, "was": was });
    let (status, text) = put(answers).await;
    assert_eq!(status, StatusCode::NO_CONTENT, "{text}");
    let now = health().await;
    assert_eq!(
        (&now["goal"], &now["kcalTarget"], &now["activity"]),
        (&json!("bulk"), &json!(2600), &json!(4)),
        "the PT's targets, the member's answer"
    );

    let other = json!({ "goal": "lose", "kcalTarget": 2000, "activity": 5, "was": was });
    let (status, text) = put(other.clone()).await;
    assert_eq!(status, StatusCode::CONFLICT, "{text}");
    assert_eq!(health().await, now, "nothing of a refused save is kept");
    // Having seen them, the member may still choose their own. Sent twice, it's no conflict with itself
    let mut seen = other;
    seen["was"] = theirs;
    for _ in 0..2 {
        assert_eq!(put(seen.clone()).await.0, StatusCode::NO_CONTENT);
    }
    assert_eq!(health().await["kcalTarget"], 2000);
}

// A date SQL Server can't hold is the sender's mistake, not a server error
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn dates_no_calendar_has_are_refused() {
    let api = api().await;
    let a = api.member().await;
    for (from, to) in [
        ("%2B12000-01-01T00:00:00Z", "%2B12000-06-01T00:00:00Z"),
        ("-0044-01-01T00:00:00Z", "-0044-06-01T00:00:00Z"),
    ] {
        let path = format!("/me/year?from={from}&to={to}");
        let (status, text) = api.by(&a, Method::GET, &path, None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{from}: {text}");
    }
    let version = Some(json!({ "version": "+12000-01-01" }));
    let (status, text) = api.by(&a, Method::PUT, "/account/privacy", version).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{text}");
}

// With no database the API says so, with a status the app takes as "try again soon", and /ready tells
// uptime checks. /health stays ok, or containerapp.yaml would restart an API that isn't at fault
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn with_the_database_down_the_api_says_it_is_down() {
    let up = api().await;
    let ip = new_ip();
    let ready = up.call(Method::GET, "/ready", None, &ip, None).await;
    assert_eq!(ready, (StatusCode::OK, json!("ok")));
    let down = api_with(|state| state.db_config.port(1)).await;
    let ready = down.call(Method::GET, "/ready", None, &ip, None).await;
    assert_eq!(ready.0, StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        ready.1.to_string().contains("isn't answering"),
        "{}",
        ready.1
    );
    let login = json!({ "email": "sam@test.invalid", "password": PASSWORD });
    let answer = down
        .call(Method::POST, "/auth/login", None, &ip, Some(login))
        .await;
    assert_eq!(answer, ready, "Log in says the same");
    let health = down.call(Method::GET, "/health", None, &ip, None).await;
    assert_eq!(health.0, StatusCode::OK);
}

#[tokio::test]
#[ignore = "needs SQL Server"]
async fn with_stripe_down_the_member_is_told_its_the_payments() {
    let api = api_with(|state| state.stripe_url = "http://127.0.0.1:1".into()).await;
    let m = api.member().await;
    let (status, text) = api.by(&m, Method::POST, "/billing/checkout", None).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert!(text.to_string().contains("payment service"), "{text}");
}

// A confirmation email the mail server had no time for goes a little later; one it refused for good
// isn't sent again
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn an_email_the_mail_server_was_too_busy_for_is_sent_later() {
    let api = api().await;
    let to = format!("{}@test.invalid", unique());
    let mail = |text: &str| letter(&api.state, &to, None, "Hi".into(), text.into()).unwrap();
    let soon = [Duration::from_millis(10)];
    deliver(&api.state, mail("Too busy for this one."), &soon).await;
    assert!(api.mailed(&to, "Too busy for this one.").await);
    let long = [Duration::from_secs(3600)];
    let refused = deliver(&api.state, mail("Refuse this one."), &long);
    let gave_up = tokio::time::timeout(Duration::from_secs(5), refused).await;
    assert!(gave_up.is_ok(), "no point in waiting an hour");
}

// Each morning ERROR_MAIL_TO hears which emails failed or were held back: once a day, on a day with
// none too, and again the next hour if that email couldn't be sent
#[tokio::test]
#[ignore = "needs SQL Server"]
async fn the_owner_hears_each_morning_which_emails_didnt_go() {
    let api = api().await;
    let owner = "errors@test.invalid";
    let mut db = connect(&api.state).await.unwrap();
    let none: &[&dyn tiberius::ToSql] = &[];
    // An earlier run's
    let old = "DELETE FROM dbo.RateLimits WHERE Bucket LIKE N'mail-report:2030%'";
    db.execute(old, none).await.unwrap();
    let report = async |utc: &str| {
        let ok = morning_report(&api.state, Moment(utc.parse().unwrap()))
            .await
            .is_ok();
        let sent = api.mail.lock().unwrap().clone();
        let sent = sent.into_iter().filter(|m| m.contains(owner));
        (ok, sent.collect::<Vec<_>>())
    };
    // As if it all happened an hour ago: a newer one may still be being tried
    let age = "INSERT INTO dbo.MissedMail (At, Email, Subject, Why, Held)
         SELECT DATEADD(HOUR, -1, At), Email, Subject, Why, Held FROM dbo.MissedMail WHERE Email = @P1;
         DELETE FROM dbo.MissedMail WHERE Email = @P1 AND At > DATEADD(MINUTE, -30, SYSUTCDATETIME())";

    let [refused, late, stranger] =
        ["refused", "late", "stranger"].map(|who| format!("{who}-{}@test.invalid", unique()));
    let mail = |to: &str, subject: &str, text: &str| {
        letter(&api.state, to, None, subject.into(), text.into()).unwrap()
    };
    deliver(&api.state, mail(&refused, "Hi", "Refuse this one."), &[]).await;
    let soon = [Duration::from_millis(10)];
    deliver(
        &api.state,
        mail(&late, "Hi", "Too busy for this one."),
        &soon,
    )
    .await;
    // One Wi-Fi's share, then a member and someone with no account ask from it
    let member = api.member().await;
    let ip = new_ip().parse().unwrap();
    for n in 0..20 {
        let _ = may_mail(&mut db, "forgot", &format!("{n}{stranger}"), ip).await;
    }
    for email in [&member.email, &stranger] {
        assert!(!may_mail(&mut db, "forgot", email, ip).await.unwrap());
    }
    for email in [&refused, &late, &member.email, &stranger] {
        db.execute(age, &[email]).await.unwrap();
    }

    // 6:59 in Sydney, in winter
    assert_eq!(report("2030-07-01T20:59:00Z").await, (true, vec![]));
    let (ok, sent) = report("2030-07-01T21:00:00Z").await;
    assert!(ok && sent.len() == 1, "{sent:?}");
    println!("{}", sent[0]);
    for text in [
        refused.as_str(),
        "554",
        &member.email,
        "Reset your",
        "Held back",
    ] {
        assert!(sent[0].contains(text), "{text}: {}", sent[0]);
    }
    for text in [&late, &stranger] {
        assert!(!sent[0].contains(text), "{text}: {}", sent[0]);
    }
    assert_eq!(
        report("2030-07-02T01:00:00Z").await.1.len(),
        1,
        "once a day"
    );
    let (_, sent) = report("2030-07-02T21:00:00Z").await;
    assert!(sent[1].contains("no missed emails"), "{}", sent[1]);
    println!("{}", sent[1]);

    // The report itself is turned away: the next hour tries again, with nothing lost
    deliver(&api.state, mail(&refused, "Refuse this one.", "Hi"), &[]).await;
    db.execute(age, &[&refused]).await.unwrap();
    // 7 and 8 in summer
    for utc in ["2030-01-10T20:00:00Z", "2030-01-10T21:00:00Z"] {
        assert!(!report(utc).await.0, "tried and failed");
    }
    let kept = "SELECT Id FROM dbo.MissedMail WHERE Email = @P1";
    assert!(one_row(&mut db, kept, &[&refused]).await.unwrap().is_some());
    let done = "DELETE FROM dbo.MissedMail WHERE Email = @P1";
    db.execute(done, &[&refused]).await.unwrap();
}

async fn zz_explore(table: &str, cases: &[&str]) {
    const SECS: u64 = 8;
    let api = Arc::new(api().await);
    let pt = api.member().await;
    api.grant(&pt, "IsCoach").await;
    let mut db = connect(&api.state).await.unwrap();
    let mut making = tokio::task::JoinSet::new();
    for _ in 0..30 {
        let api = api.clone();
        making.spawn(async move { api.member().await });
    }
    let mut members = Vec::new();
    while let Some(m) = making.join_next().await {
        let m = m.unwrap();
        db.execute(
            "INSERT INTO dbo.Coaching (CoachId, Email, ClientId, Status) VALUES (@P1, @P2, @P3, 'active')",
            &[&pt.id, &m.email, &m.id],
        )
        .await
        .unwrap();
        let link = count_rows(&mut db, "SELECT Id FROM dbo.Coaching WHERE ClientId = @P1", &[&m.id])
            .await
            .unwrap();
        members.push((m, link));
    }
    let today = Day(Timestamp::now().to_zoned(jiff::tz::TimeZone::UTC).date());
    let t = json!(today);
    let goal = json!({ "goal": "maintain", "kcalTarget": 2200 });
    let mut was = goal.clone();
    was["was"] = json!({});
    for name in cases {
        let (method, path, body) = match *name {
            "reminders both" => (Method::PUT, "/me/reminders", json!({ "zone": "UTC", "train": { "days": "135", "hour": 18 }, "weigh": { "hour": 7 } })),
            "reminders one" => (Method::PUT, "/me/reminders", json!({ "zone": "UTC", "weigh": { "hour": 7 } })),
            "health" => (Method::PUT, "/me/health", goal.clone()),
            "health was" => (Method::PUT, "/me/health", was.clone()),
            "goal weight" => (Method::PUT, "/me/goal-weight", json!({ "kg": 75.0 })),
            "weights" => (Method::PUT, "/me/weights", json!({ "date": t, "kg": 80.0 })),
            "water put" => (Method::PUT, "/me/water", json!({ "date": t, "ml": 500 })),
            "water post" => (Method::POST, "/me/water", json!({ "date": t, "ml": 500 })),
            "measure" => (Method::PUT, "/me/measurements", json!({ "date": t, "part": "waist", "cm": 80.0 })),
            "birth date" => (Method::PUT, "/account/birth-date", json!({ "birthDate": "1990-05-17" })),
            "pt targets" => (Method::PUT, "", goal.clone()),
            _ => (Method::POST, "/auth/verify", json!({})),
        };
        let mut answers: std::collections::BTreeMap<String, u32> = Default::default();
        let mut rounds = 0;
        let start = std::time::Instant::now();
        while start.elapsed().as_secs() < SECS {
            rounds += 1;
            for (m, _) in &members {
                let mut db = connect(&api.state).await.unwrap();
                set_user(&mut db, m.id).await.unwrap();
                db.execute(format!("DELETE FROM dbo.{table} WHERE UserId = @P1"), &[&m.id]).await.unwrap();
                if *name == "verify" {
                    db.execute("UPDATE dbo.Users SET EmailVerified = 0, PendingBirthDate = '19900517' WHERE Id = @P1", &[&m.id]).await.unwrap();
                }
            }
            let mut sent = tokio::task::JoinSet::new();
            for (m, link) in &members {
                let (who, at, body) = match *name {
                    "pt targets" => (&pt, format!("/coach/clients/{link}/targets"), body.clone()),
                    "verify" => (m, path.into(), json!({ "token": make_verify_token(m.id, &api.state.jwt_secret).unwrap() })),
                    _ => (m, path.to_string(), body.clone()),
                };
                let req = api
                    .http
                    .request(method.clone(), format!("{}{at}", api.base))
                    .bearer_auth(&who.token)
                    .header("x-forwarded-for", if *name == "verify" { new_ip() } else { m.ip.clone() })
                    .json(&body);
                sent.spawn(async move {
                    let r = req.send().await.unwrap();
                    let s = r.status();
                    (s, r.text().await.unwrap())
                });
            }
            while let Some(r) = sent.join_next().await {
                let (s, text) = r.unwrap();
                let key = if s.is_success() { s.as_u16().to_string() } else { format!("{s} {text}") };
                *answers.entry(key).or_default() += 1;
            }
        }
        println!("RESULT {name}: {rounds} rounds {answers:?}");
    }
}
macro_rules! zz { ($($f:ident $t:literal $c:expr;)*) => { $(
    #[tokio::test(flavor = "multi_thread")]
    #[ignore = "needs SQL Server"]
    async fn $f() { zz_explore($t, &$c).await; }
)* } }
zz! {
    zz_reminders "Reminders" ["reminders both", "reminders one"];
    zz_profiles "Profiles" ["health", "health was", "goal weight", "birth date", "pt targets", "verify"];
    zz_weights "BodyWeights" ["weights"];
    zz_water "WaterIntake" ["water put", "water post"];
    zz_measure "BodyMeasurements" ["measure"];
}
