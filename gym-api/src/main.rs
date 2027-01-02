mod admin;
mod auth;
mod billing;
mod captcha;
mod coaching;
mod dates;
mod discounts;
mod drafts;
mod exercises;
mod extractors;
mod marketing;
mod messages;
mod missed_mail;
mod models;
mod notices;
mod nutrition;
mod passwords;
mod push;
mod reminders;
mod routines;
mod social;
mod state;
mod stripe;
mod text;
mod tokens;
mod two_factor;
mod workouts;

// End to end, against a real SQL Server: cargo test -- --ignored
#[cfg(test)]
mod api_tests;

use std::{env, net::SocketAddr, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::DefaultBodyLimit,
    http::{HeaderMap, header},
    middleware,
    response::{Html, IntoResponse, Response},
    routing::{delete, get, post, put},
};
use lettre::{
    AsyncSmtpTransport, Tokio1Executor, message::Mailbox,
    transport::smtp::authentication::Credentials as SmtpCredentials,
};
use tiberius::{AuthMethod, Config};

use crate::admin::{
    admin_health, admin_stats, list_users, reactivate_user, send_reset_link, set_role,
};
use crate::auth::{
    accept_privacy, change_email, change_password, confirm_email, delete_account, delete_avatar,
    erase_account, forgot_password, get_profile, login, logout, put_avatar, put_birth_date,
    put_language, put_name, reactivate_account, refresh, register, reset_password, send_support,
    verify_email,
};
use crate::billing::{create_checkout, create_portal, get_price, sync_billing, webhook};
use crate::coaching::{
    accept_coach, add_client_routine, client_food, client_routines, client_targets, client_weights,
    client_workout, client_workouts, decline_coach, edit_client_routine, end_client, end_coach,
    invite_client, list_clients, my_coach, remove_client_routine, set_client_targets,
};
use crate::dates::Moment;
use crate::discounts::{create_discount, list_discounts, turn_off_discount};
use crate::drafts::{delete_draft, get_draft, put_draft};
use crate::exercises::{
    create_exercise, create_my_exercise, delete_exercise, delete_my_exercise, exercise_routines,
    how_to, list_exercises, update_exercise, update_my_exercise,
};
use crate::marketing::{list_marketing, put_marketing, unsubscribe};
use crate::messages::{
    WAITING, WAITING_PER_CLIENT, delete_chat, delete_message, edit_message, list_messages,
    read_messages, report_chat, send_message, tell_everyone, unread, wait_for_news,
};
use crate::notices::{
    add_upcoming, delete_upcoming, end_announcement, get_announcement, list_upcoming,
    post_announcement, see_announcement,
};
use crate::nutrition::{
    add_food, add_foods, barcode_food, change_water, create_recipe, create_saved_meal, delete_food,
    delete_health, delete_measurement, delete_recipe, delete_saved_meal, delete_weight,
    get_goal_weight, get_health, get_water, list_food, list_measurements, list_recipes,
    list_saved_meals, list_weights, put_goal_weight, put_health, put_measurement, put_water,
    put_weight, recent_food, update_food, update_recipe,
};
use crate::passwords::totp_key;
use crate::push::{add_push, push_key, remove_push};
use crate::reminders::{get_reminders, put_reminders, send_due};
use crate::routines::{create_routine, delete_routine, list_routines, update_routine};
use crate::social::{Apple, GOOGLE_KEYS, Provider, apple_to_android, social_login};
use crate::state::{
    ApiResult, AppState, Db, IN_FLIGHT, Idle, PER_CLIENT, TIME_LIMIT, batch, busy_limit,
    client_error, connect, count_rows, http_client, internal, ip_limit, one_row,
};
use crate::text::speak_theirs;
use crate::two_factor::{seal_old_secrets, totp_confirm, totp_disable, totp_setup, totp_verify};
use crate::workouts::{
    best_lift, create_workout, delete_workout, exercise_progress, export_data, get_workout,
    import_workouts, insights, last_sets, list_workouts, muscle_sets, recent_exercises, records,
    update_workout, workout_days, year_review,
};

fn env_or(key: &str, default: &str) -> String {
    env::var(key).unwrap_or_else(|_| default.to_string())
}

fn env_required(key: &str) -> String {
    env::var(key).unwrap_or_else(|_| panic!("{key} is not set. Check your .env file."))
}

// The loader stops at the first line it can't read, so every setting after it goes missing.
// Names the line and setting but never prints the value: it may be a password.
// None = nothing to fix (no .env at all is fine when the settings come from the real environment)
fn env_file_problem(e: dotenvy::Error, contents: &str) -> Option<String> {
    match e {
        dotenvy::Error::Io(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        // `bad` is just the part that failed (usually the value), so find the line it's on
        dotenvy::Error::LineParse(bad, _) => Some(
            match contents
                .lines()
                .enumerate()
                .find(|(_, l)| l.contains(bad.as_str()))
            {
                Some((n, line)) => format!(
                    "Line {} of .env ({}) can't be read. Put a value with spaces in double quotes.",
                    n + 1,
                    line.split_once('=')
                        .map_or("no = sign", |(key, _)| key.trim())
                ),
                None => "A line in .env can't be read. Put a value with spaces in double quotes."
                    .to_string(),
            },
        ),
        _ => Some("Can't read .env.".to_string()),
    }
}

// Comma-separated ids in one setting, e.g. Google's web, iPhone and Android client ids
fn id_list(ids: &str) -> Vec<String> {
    ids.split(',')
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .map(String::from)
        .collect()
}

// Sign in with Apple, switched on by APPLE_APP_ID (the bundle ID). Apple then also needs the key made
// for it on Apple's developer site, to revoke a member's sign-in when they delete their account
fn apple_from_env(app_id: String) -> Apple {
    let key_file = env_required("APPLE_PRIVATE_KEY_FILE");
    let pem = std::fs::read(&key_file).unwrap_or_else(|e| panic!("can't read {key_file}: {e}"));
    Apple::new(
        app_id,
        env::var("APPLE_WEB_ID").ok(),
        env_required("APPLE_TEAM_ID"),
        env_required("APPLE_KEY_ID"),
        jsonwebtoken::EncodingKey::from_ec_pem(&pem)
            .expect("APPLE_PRIVATE_KEY_FILE must be the .p8 key file from Apple"),
    )
}

fn db_config() -> Config {
    let mut db_config = Config::new();
    db_config.host(env_required("DB_HOST"));
    db_config.port(
        env_or("DB_PORT", "1433")
            .parse()
            .expect("DB_PORT must be a number"),
    );
    db_config.database(env_or("DB_NAME", "Repnetic"));
    db_config.authentication(AuthMethod::sql_server(
        env_required("DB_USER"),
        env_required("DB_PASSWORD"),
    ));
    if env_or("DB_TRUST_CERT", "false") == "true" {
        db_config.trust_cert(); // development only: accepts SQL Server's self-signed certificate
    } else if let Ok(ca) = env::var("DB_CA_CERT") {
        // The certificate SQL Server was given (README), so checks stay on. The built-in roots
        // replace the OS store, which would be loaded again for every new connection
        db_config.trust_webpki_roots();
        db_config.trust_cert_ca(ca);
    }
    db_config
}

// The row-level security rules sql/security.sql makes: every ADD ... PREDICATE in it
const RLS_RULES: i32 = 27;

// How many of those rules are switched on in the database. security.sql is run a part at a time, so
// a skipped part would leave the API running with one less check and nothing to say so.
// gym_app sees them through security.sql's VIEW DEFINITION grant; without it this is 0
async fn rls_rules(db: &mut Db) -> ApiResult<i32> {
    count_rows(
        db,
        "SELECT COUNT(*) FROM sys.security_predicates p
         JOIN sys.security_policies s ON s.object_id = p.object_id
         WHERE s.is_enabled = 1",
        &[],
    )
    .await
}

// Fails fast at startup when SQL Server can't be reached or isn't set up as the API needs.
// The tables come from sql/schema.sql
async fn init_db(state: &AppState) {
    let mut db = connect(state)
        .await
        .expect("could not connect to SQL Server");
    // Every login and sign-up is counted here; without it they'd all answer "server error"
    batch(&mut db, "SELECT TOP 0 Bucket FROM dbo.RateLimits")
        .await
        .expect("dbo.RateLimits is missing or gym_app can't use it: run its parts of sql/schema.sql and sql/security.sql");
    // GET /account reads these each time the app opens, for every member, PT or not
    batch(
        &mut db,
        "SELECT TOP 0 IsCoach, PrivacyAccepted FROM dbo.Users; SELECT TOP 0 Id FROM dbo.Coaching",
    )
    .await
    .expect("PT coaching or the privacy policy isn't set up: run their parts of sql/schema.sql and sql/security.sql");
    batch(&mut db, "SELECT TOP 0 Edited FROM dbo.Messages")
        .await
        .expect("dbo.Messages is missing, out of date, or gym_app can't use it: run the PT messages parts of sql/schema.sql and sql/security.sql");
    // Every message sent looks there for the other one's phones
    batch(&mut db, "SELECT TOP 0 Messages FROM dbo.PushDevices")
        .await
        .expect("dbo.PushDevices is missing, out of date, or gym_app can't use it: run the phone notifications and reminders parts of sql/schema.sql and sql/security.sql");
    // Looked in every minute, so without it no reminder would ever go
    batch(&mut db, "SELECT TOP 0 NextAt FROM dbo.Reminders")
        .await
        .expect("dbo.Reminders is missing or gym_app can't use it: run the reminders parts of sql/schema.sql and sql/security.sql");
    // The Weight card asks for it, and leaves the goal out without it, so nobody would notice
    batch(&mut db, "SELECT TOP 0 GoalKg FROM dbo.Profiles")
        .await
        .expect("dbo.Profiles has no GoalKg: run its part of sql/schema.sql");
    // The apps ask for it each time they open, and carry on without it, so nobody would notice
    batch(&mut db, "SELECT TOP 0 Version FROM dbo.WorkoutDrafts")
        .await
        .expect("dbo.WorkoutDrafts is missing or gym_app can't use it: run the workout in progress parts of sql/schema.sql and sql/security.sql");
    // Every list of routines reads it
    batch(&mut db, "SELECT TOP 0 SetByCoach FROM dbo.Routines")
        .await
        .expect("dbo.Routines has no SetByCoach: run its part of sql/schema.sql");
    // Every list of exercises reads it
    batch(&mut db, "SELECT TOP 0 Instructions FROM dbo.Exercises")
        .await
        .expect("dbo.Exercises has no Instructions: run its part of sql/schema.sql");
    // Every food logged names it; without it they'd all answer "server error"
    batch(&mut db, "SELECT TOP 0 ClientId FROM dbo.FoodEntries")
        .await
        .expect("dbo.FoodEntries has no ClientId: run its part of sql/schema.sql");
    // The same for every workout, routine, saved meal and glass of water
    batch(
        &mut db,
        "SELECT TOP 0 SaveId FROM dbo.Workouts; SELECT TOP 0 ClientId FROM dbo.Routines;
         SELECT TOP 0 ClientId FROM dbo.SavedMeals; SELECT TOP 0 LastAdd FROM dbo.WaterIntake",
    )
    .await
    .expect("SaveId, ClientId or LastAdd is missing: run the last part of sql/schema.sql");
    // GET /account reads them each time the app opens
    batch(
        &mut db,
        "SELECT TOP 0 SeenAnnouncement FROM dbo.Users; SELECT TOP 0 Id FROM dbo.Announcements",
    )
    .await
    .expect("What's new isn't set up: run its parts of sql/schema.sql and sql/security.sql");
    // Every sign-up writes it
    batch(&mut db, "SELECT TOP 0 PendingBirthDate FROM dbo.Users")
        .await
        .expect("dbo.Users has no PendingBirthDate: run its part of sql/schema.sql");
    // GET /account reads it each time the app opens
    batch(&mut db, "SELECT TOP 0 AgeChecked FROM dbo.Users")
        .await
        .expect("dbo.Users has no AgeChecked: run its part of sql/schema.sql");
    // GET /account reads it each time the app opens
    batch(&mut db, "SELECT TOP 0 Language FROM dbo.Users")
        .await
        .expect("dbo.Users has no Language: run its part of sql/schema.sql");
    // GET /account and every sign-up use the first, and unsubscribing the second
    batch(
        &mut db,
        "SELECT TOP 0 MarketingOptInAt FROM dbo.Users; SELECT TOP 0 Email FROM dbo.MarketingOptOuts",
    )
    .await
    .expect("Marketing emails aren't set up: run their parts of sql/schema.sql and sql/security.sql");
    // Written only when an email doesn't go, so nobody would notice
    batch(&mut db, "SELECT TOP 0 Id FROM dbo.MissedMail")
        .await
        .expect("dbo.MissedMail is missing or gym_app can't use it: run its parts of sql/schema.sql and sql/security.sql");
    // Without it SQL Server can read the member's tag wrong on a reused connection (state::wipe)
    let one_core = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM sys.database_scoped_configurations
         WHERE name = 'MAXDOP' AND TRY_CAST(value AS INT) = 1",
        &[],
    )
    .await
    .expect("could not read the database's settings");
    assert_eq!(
        one_core, 1,
        "MAXDOP isn't 1, so members could be shown wrong rows: run the last part of sql/schema.sql"
    );
    // The hourly clean-up runs it, or unanswered invites outstay the 30 days the privacy policy promises
    let can_expire = one_row(
        &mut db,
        "SELECT HAS_PERMS_BY_NAME('dbo.ExpireInvites', 'OBJECT', 'EXECUTE')",
        &[],
    )
    .await
    .expect("could not check gym_app's rights")
    .and_then(|r| r.get::<i32, _>(0));
    assert_eq!(
        can_expire,
        Some(1),
        "gym_app can't run dbo.ExpireInvites: run the PT coaching part of sql/schema.sql and sql/security.sql"
    );
    let sealed = seal_old_secrets(state, &mut db)
        .await
        .expect("could not seal the 2FA secrets saved before TOTP_KEY");
    if sealed > 0 {
        println!("Sealed {sealed} 2FA secrets with TOTP_KEY");
    }
    // A live Stripe key means real members and real money, so the database must be the locked-down
    // gym_app login (sql/security.sql), and its certificate checked: skipping that would let anyone
    // in between read and change every query
    if state.stripe_key.contains("_live_") {
        // Cloudflare's test secrets (1x…, 2x…, 3x… in the README) answer the same for every token
        assert!(
            state
                .turnstile
                .as_ref()
                .is_some_and(|t| !t.secret.ends_with("x0000000000000000000000000000000AA")),
            "With a live Stripe key sign-up needs its captcha: set TURNSTILE_SECRET to the widget's real secret"
        );
        let owner = one_row(&mut db, "SELECT IS_MEMBER('db_owner')", &[])
            .await
            .expect("could not check the database login")
            .and_then(|r| r.get::<i32, _>(0));
        assert_eq!(
            owner,
            Some(0),
            "With a live Stripe key the API must connect as gym_app (sql/security.sql), not an admin login"
        );
        assert!(
            env_or("DB_TRUST_CERT", "false") != "true",
            "DB_TRUST_CERT is for development only. Remove it before using a live Stripe key"
        );
        let rules = rls_rules(&mut db)
            .await
            .expect("could not count the row-level security rules");
        assert_eq!(
            rules, RLS_RULES,
            "With a live Stripe key every row-level security rule must be on: run the parts of sql/security.sql this database is missing (the last one lets the API see them)"
        );
        // The recipes part grants UPDATE only after its rule, so the count above can't tell a part
        // stopped between the two, which leaves members unable to save an edited recipe
        let can_edit_recipes = one_row(
            &mut db,
            "SELECT HAS_PERMS_BY_NAME('dbo.SavedMeals', 'OBJECT', 'UPDATE')",
            &[],
        )
        .await
        .expect("could not check gym_app's rights")
        .and_then(|r| r.get::<i32, _>(0));
        assert_eq!(
            can_edit_recipes,
            Some(1),
            "gym_app can't update dbo.SavedMeals: run the Recipes part of sql/security.sql to the end"
        );
    }
}

// "ok" while the API runs, even with no database, for containerapp.yaml's probe: a restart wouldn't bring
// the database back. A small page when a person opens it in a browser. Uptime checks want /ready
async fn health(headers: HeaderMap) -> Response {
    let browser = headers
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|accept| accept.contains("text/html"));
    if browser {
        Html(include_str!("health.html")).into_response()
    } else {
        "ok".into_response()
    }
}

// Every route, with the per-IP limit on the ones that check a password or send mail. main() serves it,
// and so do the API tests (api_tests.rs), so they exercise exactly what members reach
fn routes(state: Arc<AppState>) -> Router {
    let limited = Router::new()
        // For uptime checks, and the server-down notice on Log in: ip_limit has asked the database by the
        // time this answers, and answers 503 itself when it can't
        .route("/ready", get(async || "ok"))
        // runs a full Argon2 hash, so it needs a limit too
        .route("/auth/register", post(register))
        .route("/auth/login", post(login))
        // checks a token with Apple or Google, so it shares the login limit
        .route("/auth/social", post(social_login))
        .route("/auth/2fa/verify", post(totp_verify))
        .route("/auth/reset", post(reset_password))
        .route("/auth/verify", post(verify_email))
        .route("/auth/email", post(confirm_email))
        .route("/auth/forgot", post(forgot_password))
        // open to anyone, as the emails also go to people with no account
        .route("/unsubscribe", post(unsubscribe))
        // both check a password, so they share the login limit
        .route("/auth/password", post(change_password))
        // checks a password and sends mail
        .route("/account/email", post(change_email))
        .route("/auth/2fa/disable", post(totp_disable))
        // checks a password, so it needs the same limit as login
        .route("/auth/reactivate", post(reactivate_account))
        // /auth/delete only deactivates (an older name); /auth/erase deletes for good
        .route("/auth/delete", delete(delete_account))
        .route("/auth/erase", delete(erase_account))
        .route("/auth/2fa/setup", post(totp_setup))
        // Crash reports: open to anyone, as an app can crash before logging in, so limited like login.
        // A report is a message and a stack, so 16 KB is plenty
        .route(
            "/client-errors",
            post(client_error).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .layer(middleware::from_fn_with_state(state.clone(), ip_limit));

    Router::new()
        .route("/health", get(health))
        // Not per-IP limited: it checks no password and sends no mail, so it costs no more than any
        // signed-in request. Limited, a gym's shared Wi-Fi ran out of tries and signed members out
        .route("/auth/refresh", post(refresh))
        .route("/auth/logout", post(logout))
        // Apple's sign-in page posts here for the Android app. Not per-IP limited: it only passes the
        // answer on, and /auth/social checks it
        .route(
            "/auth/apple/android",
            post(apple_to_android).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/account", get(get_profile))
        .route("/account/avatar", put(put_avatar).delete(delete_avatar))
        .route("/account/name", put(put_name))
        .route("/account/support", post(send_support))
        .route("/account/privacy", put(accept_privacy))
        .route("/account/birth-date", put(put_birth_date))
        .route("/account/language", put(put_language))
        .route("/account/marketing", put(put_marketing))
        .route("/auth/2fa/confirm", post(totp_confirm))
        .route("/admin/users", get(list_users))
        .route("/admin/stats", get(admin_stats))
        .route("/admin/health", get(admin_health))
        .route(
            "/admin/discounts",
            get(list_discounts).post(create_discount),
        )
        .route("/admin/discounts/{id}/off", post(turn_off_discount))
        .route(
            "/admin/announcement",
            get(get_announcement)
                .post(post_announcement)
                .delete(end_announcement),
        )
        .route("/admin/marketing", get(list_marketing))
        .route("/admin/upcoming", post(add_upcoming))
        .route("/admin/upcoming/{id}", delete(delete_upcoming))
        .route("/account/announcement", put(see_announcement))
        .route("/upcoming", get(list_upcoming))
        .route("/admin/users/{id}/role", put(set_role))
        .route("/admin/users/{id}/reset-link", post(send_reset_link))
        .route("/admin/users/{id}/reactivate", post(reactivate_user))
        .route("/exercises", get(list_exercises))
        .route("/admin/exercises", post(create_exercise))
        .route("/workouts", get(list_workouts).post(create_workout))
        // A CSV import, IMPORT_BATCH workouts a request instead of one
        .route("/workouts/import", post(import_workouts))
        .route("/me/muscles", get(muscle_sets))
        .route("/me/insights", get(insights))
        .route("/me/records", get(records))
        .route("/me/export", get(export_data))
        .route("/me/workout-days", get(workout_days))
        .route("/me/year", get(year_review))
        .route("/me/exercises", post(create_my_exercise))
        .route(
            "/me/exercises/{id}",
            put(update_my_exercise).delete(delete_my_exercise),
        )
        .route("/me/exercises/recent", get(recent_exercises))
        .route(
            "/workouts/{id}",
            get(get_workout).put(update_workout).delete(delete_workout),
        )
        .route("/exercises/{id}/how-to", get(how_to))
        .route("/exercises/{id}/last", get(last_sets))
        .route("/exercises/{id}/best", get(best_lift))
        .route("/routines", get(list_routines).post(create_routine))
        .route("/routines/{id}", put(update_routine).delete(delete_routine))
        .route(
            "/admin/exercises/{id}",
            put(update_exercise).delete(delete_exercise),
        )
        .route("/admin/exercises/{id}/routines", get(exercise_routines))
        .route(
            "/me/health",
            get(get_health).put(put_health).delete(delete_health),
        )
        .route("/me/food", get(list_food).post(add_food))
        .route("/me/food/recent", get(recent_food))
        .route("/me/food/many", post(add_foods))
        .route("/me/meals", get(list_saved_meals).post(create_saved_meal))
        .route("/me/meals/{id}", delete(delete_saved_meal))
        .route("/me/recipes", get(list_recipes).post(create_recipe))
        .route("/me/recipes/{id}", put(update_recipe).delete(delete_recipe))
        .route("/me/weights", get(list_weights).put(put_weight))
        .route("/me/weights/{date}", delete(delete_weight))
        .route("/me/goal-weight", get(get_goal_weight).put(put_goal_weight))
        .route("/me/food/{id}", put(update_food).delete(delete_food))
        .route("/billing/price", get(get_price))
        .route("/billing/checkout", post(create_checkout))
        .route("/billing/portal", post(create_portal))
        .route("/billing/sync", post(sync_billing))
        .route("/food/barcode/{code}", get(barcode_food))
        .route("/exercises/{id}/progress", get(exercise_progress))
        .route("/stripe/webhook", post(webhook))
        .route(
            "/me/water",
            get(get_water).put(put_water).post(change_water),
        )
        .route(
            "/me/measurements",
            get(list_measurements).put(put_measurement),
        )
        .route("/me/measurements/{date}/{part}", delete(delete_measurement))
        // PT coaching (KAN-28). {id} is the link, never a member's id
        .route("/coach/clients", get(list_clients).post(invite_client))
        .route("/coach/clients/{id}/end", post(end_client))
        .route(
            "/coach/clients/{id}/routines",
            get(client_routines).post(add_client_routine),
        )
        .route(
            "/coach/clients/{id}/routines/{routine}",
            put(edit_client_routine).delete(remove_client_routine),
        )
        .route(
            "/coach/clients/{id}/targets",
            get(client_targets).put(set_client_targets),
        )
        .route("/coach/clients/{id}/workouts", get(client_workouts))
        .route(
            "/coach/clients/{id}/workouts/{workout}",
            get(client_workout),
        )
        .route("/coach/clients/{id}/food", get(client_food))
        .route("/coach/clients/{id}/weights", get(client_weights))
        .route("/me/coach", get(my_coach))
        .route("/me/coach/{id}/accept", post(accept_coach))
        .route("/me/coach/{id}/decline", post(decline_coach))
        .route("/me/coach/{id}/end", post(end_coach))
        // Their messages, the same routes for the PT and the client. {id} is the link here too
        .route("/chats/unread", get(unread))
        .route("/chats/{id}", delete(delete_chat))
        .route(
            "/chats/{id}/messages",
            get(list_messages).post(send_message),
        )
        .route(
            "/chats/{id}/messages/{message}",
            put(edit_message).delete(delete_message),
        )
        .route("/chats/{id}/read", put(read_messages))
        .route("/chats/{id}/report", post(report_chat))
        // The workout in progress, for the member's other devices
        .route("/me/draft", get(get_draft).put(put_draft))
        .route("/me/draft/{client_id}", delete(delete_draft))
        // The browser's notifications: of new messages, and reminders to train and weigh in
        .route("/me/push", get(push_key).post(add_push).delete(remove_push))
        .route("/me/reminders", get(get_reminders).put(put_reminders))
        .merge(limited)
        // Outside every route above, so a request turned away never opens a database connection
        .layer(middleware::from_fn_with_state(
            (&IN_FLIGHT, &PER_CLIENT, TIME_LIMIT),
            busy_limit,
        ))
        // After that layer, so outside it: a wait takes one of its own places, not everyone's
        .route(
            "/chats/wait",
            get(wait_for_news).layer(middleware::from_fn_with_state(
                (&WAITING, &WAITING_PER_CLIENT, TIME_LIMIT),
                busy_limit,
            )),
        )
        // Outermost, so every answer is in the app's language, being turned away included
        .layer(middleware::from_fn(speak_theirs))
        .with_state(state)
}

#[tokio::main]
async fn main() {
    // The API runs from gym-api/, where .env lives; the file is only read again to word the error
    if let Err(e) = dotenvy::dotenv()
        && let Some(problem) =
            env_file_problem(e, &std::fs::read_to_string(".env").unwrap_or_default())
    {
        panic!("{problem}");
    }
    let jwt_secret = env_required("JWT_SECRET");
    // A short key can be cracked from any token, letting someone forge an admin login
    assert!(
        jwt_secret.len() >= 32,
        "JWT_SECRET must be at least 32 characters. Make one with: openssl rand -base64 48"
    );
    // Seals members' 2FA secrets in the database. Keep it: with a changed or lost key no 2FA member
    // can log in (codes or recovery codes) until their 2FA is off: an admin reset link, or SQL for admins
    let totp_setting = env_required("TOTP_KEY");
    assert!(
        totp_setting.len() >= 32,
        "TOTP_KEY must be at least 32 characters. Make one with: openssl rand -base64 48"
    );
    let smtp_port: u16 = env_or("SMTP_PORT", "587")
        .parse()
        .expect("SMTP_PORT must be a number");
    let smtp_host = env_required("SMTP_HOST");
    // Port 1025 = Mailpit on this machine, which has no TLS; real providers get TLS via relay()
    let mut mailer = if smtp_port == 1025 {
        AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&smtp_host).port(smtp_port)
    } else if smtp_port == 587 {
        // 587 starts unencrypted and upgrades with STARTTLS; relay() expects TLS from the first byte (465)
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&smtp_host)
            .expect("bad SMTP_HOST")
            .port(smtp_port)
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::relay(&smtp_host)
            .expect("bad SMTP_HOST")
            .port(smtp_port)
    };
    if let (Ok(u), Ok(p)) = (env::var("SMTP_USER"), env::var("SMTP_PASSWORD")) {
        mailer = mailer.credentials(SmtpCredentials::new(u, p));
    }
    let mailer = mailer.build();
    let mail_from: Mailbox = env_required("MAIL_FROM")
        .parse()
        .expect("MAIL_FROM must look like Repnetic <no-reply@yourgym.com>");

    let state = Arc::new(AppState {
        db_config: db_config(),
        idle: Idle::default(),
        jwt_secret,
        totp_key: totp_key(&totp_setting),
        // Required: a forgotten one would quietly put localhost links in every email and Stripe redirect
        frontend_url: env_required("FRONTEND_URL"),
        mailer,
        // Set it when MAIL_FROM's inbox is the account that sends: Gmail files a message it sent to
        // itself under Sent only, not the inbox
        support_mail_to: env::var("SUPPORT_MAIL_TO")
            .unwrap_or_else(|_| mail_from.email.to_string()),
        mail_from,
        error_mail_to: env::var("ERROR_MAIL_TO").ok(),
        http: http_client(),
        stripe_key: env_required("STRIPE_KEY"),
        stripe_url: "https://api.stripe.com/v1".into(),
        stripe_price_id: env_required("STRIPE_PRICE_ID"),
        stripe_yearly_price_id: env::var("STRIPE_YEARLY_PRICE_ID")
            .ok()
            .filter(|id| !id.is_empty()),
        stripe_webhook_secret: env_required("STRIPE_WEBHOOK_SECRET"),
        food_user_agent: env_required("FOOD_USER_AGENT"),
        google: env::var("GOOGLE_CLIENT_IDS")
            .ok()
            .map(|ids| Provider::google(id_list(&ids), GOOGLE_KEYS.into())),
        apple: env::var("APPLE_APP_ID").ok().map(apple_from_env),
        turnstile: env::var("TURNSTILE_SECRET")
            .ok()
            .filter(|s| !s.is_empty())
            .map(|secret| captcha::Turnstile {
                secret,
                verify_url: captcha::VERIFY_URL.into(),
            }),
    });

    init_db(&state).await;

    // A rate-limit row past its Tat has every try back, the same as no row; drop those so the
    // table stays small. Also deletes PT invites unanswered or declined 30 days ago
    // (dbo.ExpireInvites), sign-in records older than 13 months (dbo.PruneEvents), and sign-ups not
    // confirmed in 30 days (dbo.ExpireSignUps). Each process does it, which is harmless
    let cleanup_state = state.clone();
    tokio::spawn(async move {
        let mut every_hour = tokio::time::interval(Duration::from_secs(60 * 60));
        loop {
            every_hour.tick().await;
            // internal() logs a failure; the next hour tries again
            if let Ok(mut db) = connect(&cleanup_state).await.map_err(internal) {
                let _ = batch(
                    &mut db,
                    "DELETE FROM dbo.RateLimits WHERE Tat < SYSUTCDATETIME();
                     EXEC dbo.ExpireInvites;",
                )
                .await;
                // Apart, so a database without it yet (sql/schema.sql not run) only logs the error
                let _ = batch(&mut db, "EXEC dbo.PruneEvents").await;
                let _ = batch(&mut db, "EXEC dbo.ExpireSignUps").await;
            }
            let _ = missed_mail::morning_report(&cleanup_state, Moment::now()).await;
        }
    });
    // Reminders to train and to weigh in. Every process looks each minute; send_due makes sure only one
    // of them sends each
    let reminder_state = state.clone();
    tokio::spawn(async move {
        let mut every_minute = tokio::time::interval(Duration::from_secs(60));
        loop {
            every_minute.tick().await;
            // Logged where it failed (internal); the next minute tries again
            let _ = send_due(&reminder_state).await;
        }
    });
    // Under /api, the address members use, so the tunnel can pass requests through unchanged
    let app = Router::new().nest("/api", routes(state));

    let addr = env_or("BIND_ADDR", "127.0.0.1:5080");
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .expect("could not bind address");
    println!("Listening on http://{addr}");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .with_graceful_shutdown(asked_to_stop())
    .await
    .unwrap();
}

// Returns when this program is asked to stop: Ctrl-C, or how Docker, Azure and Windows end one. The
// server then takes no new requests and finishes the ones it has, so a restart can't cut a save in two
async fn asked_to_stop() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("could not listen for Ctrl-C");
    };
    #[cfg(unix)]
    let ended = async {
        use tokio::signal::unix::{SignalKind, signal};
        signal(SignalKind::terminate())
            .expect("could not listen for SIGTERM")
            .recv()
            .await;
    };
    // The console window closed, or Windows shutting down
    #[cfg(windows)]
    let ended = async {
        use tokio::signal::windows::{ctrl_close, ctrl_shutdown};
        let mut close = ctrl_close().expect("could not listen for the window closing");
        let mut shutdown = ctrl_shutdown().expect("could not listen for Windows shutting down");
        tokio::select! { _ = close.recv() => {}, _ = shutdown.recv() => {} }
    };
    tokio::select! { () = ctrl_c => {}, () = ended => {} }
    println!("Stopping: finishing the requests already here");
    tell_everyone();
    // No request lasts longer than TIME_LIMIT, but a connection can sit open: don't wait for that
    tokio::spawn(async {
        tokio::time::sleep(TIME_LIMIT).await;
        std::process::exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bad_env_line_is_named_without_its_value() {
        let file = "A=1\nSMTP_PASSWORD=abcd efgh ijkl\nMAIL_FROM=x\n";
        let err = dotenvy::from_read_iter(file.as_bytes())
            .find_map(Result::err)
            .unwrap();
        let msg = env_file_problem(err, file).unwrap();
        assert!(
            msg.contains("Line 2") && msg.contains("SMTP_PASSWORD"),
            "{msg}"
        );
        assert!(
            !msg.contains("abcd"),
            "the value must not be printed: {msg}"
        );
        let missing = dotenvy::Error::Io(std::io::ErrorKind::NotFound.into());
        assert!(env_file_problem(missing, "").is_none(), "no .env is fine");
    }

    #[tokio::test]
    async fn health_is_plain_ok_unless_a_browser_asks() {
        let body = async |accept: Option<&str>| {
            let mut headers = HeaderMap::new();
            if let Some(a) = accept {
                headers.insert(header::ACCEPT, a.parse().unwrap());
            }
            let res = health(headers).await;
            let bytes = axum::body::to_bytes(res.into_body(), usize::MAX)
                .await
                .unwrap();
            String::from_utf8(bytes.to_vec()).unwrap()
        };
        assert_eq!(body(None).await, "ok");
        assert_eq!(body(Some("*/*")).await, "ok", "curl");
        let page = body(Some("text/html,application/xhtml+xml,*/*;q=0.8")).await;
        assert!(page.contains("Repnetic API is running"), "{page}");
    }

    // A rule added to security.sql without RLS_RULES would stop a live API from starting
    #[test]
    fn rls_rules_counts_every_rule_security_sql_makes() {
        let made = include_str!("../sql/security.sql")
            .matches(" PREDICATE ")
            .count();
        assert_eq!(made, RLS_RULES as usize);
    }

    // As gym_app (CI connects as it, after security.sql), so the VIEW DEFINITION grant is tested too
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn every_row_level_security_rule_is_on_and_seen() {
        let mut db = state::test_db().await;
        assert_eq!(rls_rules(&mut db).await.unwrap(), RLS_RULES);
    }

    // Needs SQL Server, as CI's api-db job has. Run after schema.sql and security.sql:
    // cargo test -- --ignored
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn a_rate_limit_allows_its_burst_then_refills() {
        let mut db = state::test_db().await;
        let bucket = format!("test:{}", std::process::id());
        let other = format!("{bucket}:other");
        // 2 at once, then one more every second
        let mut try_once = async |b: &str| state::allow(&mut db, b, 1, 2).await.unwrap();
        assert!(try_once(&bucket).await && try_once(&bucket).await);
        assert!(!try_once(&bucket).await, "the 3rd try at once");
        assert!(try_once(&other).await, "another bucket has its own tries");
        tokio::time::sleep(Duration::from_millis(1100)).await;
        assert!(try_once(&bucket).await, "a try back after a second");
        assert!(!try_once(&bucket).await, "but only one");
        db.execute(
            "DELETE FROM dbo.RateLimits WHERE Bucket IN (@P1, @P2)",
            &[&bucket, &other],
        )
        .await
        .unwrap();
    }
}
