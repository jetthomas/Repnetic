// Sign in with Apple or Google. Apple's or Google's own sign-in sheet (on the phone, or a popup on the
// website) gives the app an ID token: a JWT that Apple or Google signed, naming the person (`sub`) and
// their email. This checks that signature and signs the member in, making the account the first time.
// From then on the member uses Repnetic's own tokens, exactly as after a password login
use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
};

use axum::{
    Form, Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    response::{Redirect, Response},
};
use jiff::Timestamp;
use jsonwebtoken::{
    Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, decode_header, encode,
    jwk::JwkSet,
};
use serde::Deserialize;
use tiberius::Row;

use crate::auth::{login_or_challenge, member_row, require_password};
use crate::extractors::{Account, verify_credentials};
use crate::models::{Confirmation, Credentials, SocialLogin};
use crate::passwords::{fits, plain, seal_secret, valid_email};
use crate::state::{
    ApiResult, AppState, Conn, Db, bad_request, client_ip, col, insert_id, internal, one_row,
    send_security_notice,
};
use crate::text::t;

pub const GOOGLE_KEYS: &str = "https://www.googleapis.com/oauth2/v3/certs";
pub const APPLE_KEYS: &str = "https://appleid.apple.com/auth/keys";
pub const APPLE_TOKEN: &str = "https://appleid.apple.com/auth/token";
pub const APPLE_REVOKE: &str = "https://appleid.apple.com/auth/revoke";
const GOOGLE_ISSUERS: &[&str] = &["https://accounts.google.com", "accounts.google.com"];
const APPLE_ISSUERS: &[&str] = &["https://appleid.apple.com"];

// One sign-in service, as set up in .env
pub struct Provider {
    // Repnetic's ids with that service; a token made for any other app is refused
    pub client_ids: Vec<String>,
    // Where it publishes the public keys its tokens are signed with
    pub keys_url: String,
    issuers: &'static [&'static str],
}

impl Provider {
    pub fn google(client_ids: Vec<String>, keys_url: String) -> Provider {
        Provider {
            client_ids,
            keys_url,
            issuers: GOOGLE_ISSUERS,
        }
    }
}

// Apple also needs Repnetic's own Apple key: to swap the one-time code for a refresh token, and
// to revoke that token when the member deletes their account (Apple requires it)
pub struct Apple {
    pub id: Provider,
    // The Services ID the website signs in with; its codes are swapped with the site's address
    pub web_id: Option<String>,
    pub team_id: String,
    pub key_id: String,
    pub private_key: EncodingKey,
    pub token_url: String,
    pub revoke_url: String,
}

impl Apple {
    // app_id is the iPhone app's bundle ID, com.barmetric.app
    pub fn new(
        app_id: String,
        web_id: Option<String>,
        team_id: String,
        key_id: String,
        private_key: EncodingKey,
    ) -> Apple {
        Apple {
            id: Provider {
                client_ids: [Some(app_id), web_id.clone()]
                    .into_iter()
                    .flatten()
                    .collect(),
                keys_url: APPLE_KEYS.into(),
                issuers: APPLE_ISSUERS,
            },
            web_id,
            team_id,
            key_id,
            private_key,
            token_url: APPLE_TOKEN.into(),
            revoke_url: APPLE_REVOKE.into(),
        }
    }
}

// How long after Apple or Google made an ID token it's taken: time enough to type a password when
// linking (social_login), and makes confirm_member's sign-in a fresh one. A copy left behind (the
// Google plugin keeps one in the website's storage) is soon useless, where exp alone gives it an hour
const ID_TOKEN_MAX_AGE_SECS: i64 = 10 * 60;

#[derive(Deserialize)]
struct IdClaims {
    sub: String,
    aud: String,
    // When it was made; both services always send it, and a token without one is refused
    iat: i64,
    email: Option<String>,
    // Google sends true or false; Apple has sent both true and "true"
    email_verified: Option<serde_json::Value>,
    given_name: Option<String>,
    family_name: Option<String>,
}

// The claims of a token that `p` signed for one of our client ids and that hasn't expired, or None
fn check_id_token(token: &str, keys: &JwkSet, p: &Provider) -> Option<IdClaims> {
    let kid = decode_header(token).ok()?.kid?;
    let key = DecodingKey::from_jwk(keys.find(&kid)?).ok()?;
    // RS256 only: both services sign with it, and a token claiming any other algorithm is refused
    let mut rules = Validation::new(Algorithm::RS256);
    rules.set_audience(&p.client_ids);
    rules.set_issuer(p.issuers);
    rules.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
    decode::<IdClaims>(token, &key, &rules)
        .ok()
        .map(|t| t.claims)
        .filter(|c| Timestamp::now().as_second() - c.iat <= ID_TOKEN_MAX_AGE_SECS)
}

async fn verify(state: &AppState, p: &Provider, token: &str) -> ApiResult<IdClaims> {
    // shortcut: fetches the keys on every sign-in; cache them (they change every few weeks) if sign-ins get busy
    let keys: JwkSet = state
        .http
        .get(&p.keys_url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(internal)?
        .json()
        .await
        .map_err(internal)?;
    check_id_token(token, &keys, p)
        .ok_or_else(|| (StatusCode::UNAUTHORIZED, t("social.failed").to_string()))
}

// The service by the name the app sent, if .env sets it up
fn provider<'a>(state: &'a AppState, name: &str) -> ApiResult<&'a Provider> {
    match name {
        "google" => state.google.as_ref(),
        "apple" => state.apple.as_ref().map(|a| &a.id),
        _ => None,
    }
    .ok_or_else(|| bad_request(t("social.notSetUp")))
}

// The token's email, when the service vouches that the person owns it
fn verified_email(c: &IdClaims) -> Option<String> {
    let vouched = matches!(&c.email_verified, Some(serde_json::Value::Bool(true)))
        || matches!(&c.email_verified, Some(serde_json::Value::String(s)) if s == "true");
    let email = c.email.as_deref()?.to_lowercase();
    (vouched && valid_email(&email) && fits(&email, 256)).then_some(email)
}

// A name to store, or None for one that's blank, too long or holds hidden characters
fn clean_name(name: Option<&str>) -> Option<String> {
    let name = name?.trim();
    (!name.is_empty() && fits(name, 100) && plain(name, false)).then(|| name.to_string())
}

// The member this Apple or Google account is linked to
async fn find_login(db: &mut Db, provider: &str, subject: &str) -> ApiResult<Option<i32>> {
    Ok(one_row(
        db,
        "SELECT UserId FROM dbo.UserLogins WHERE Provider = @P1 AND Subject = @P2",
        &[&provider, &subject],
    )
    .await?
    .and_then(|r| r.get(0)))
}

// The member with this email, looked up once per sign-in (owner_of), so the password checked and the
// account linked are the same one even if an email moves to another account in between (change_email)
pub(crate) async fn owner_of(db: &mut Db, email: &str) -> ApiResult<Option<Row>> {
    one_row(
        db,
        "SELECT Id, EmailVerified, CAST(IIF(PasswordHash IS NULL, 0, 1) AS BIT) AS HasPassword
         FROM dbo.Users WHERE Email = @P1",
        &[&email],
    )
    .await
}

// The sign-in found one account by email and that account has since changed its email
fn email_moved() -> (StatusCode, String) {
    bad_request(t("social.accountChanged"))
}

// Links the Apple or Google account to `existing` (owner_of), or makes a new member.
// `apple` is the client id and refresh token Apple issued, kept to revoke on deletion
#[allow(clippy::too_many_arguments)]
pub(crate) async fn link_or_create(
    state: &Arc<AppState>,
    db: &mut Db,
    provider: &str,
    subject: &str,
    email: &str,
    existing: Option<&Row>,
    names: (Option<String>, Option<String>),
    apple: Option<(String, String)>,
) -> ApiResult<i32> {
    let (id, existing): (i32, bool) = match existing {
        Some(row) => {
            let id = col(row, "Id")?;
            // Whoever made this account never proved the address was theirs; its owner just has.
            // So the password, date of birth and yes to marketing emails that person gave go, and any
            // session ends
            if !col::<bool>(row, "EmailVerified")? {
                db.execute(
                    "UPDATE dbo.Users SET PasswordHash = NULL, EmailVerified = 1, PendingBirthDate = NULL, MarketingOptInAt = NULL, SessionVersion = SessionVersion + 1 WHERE Id = @P1",
                    &[&id],
                )
                .await
                .map_err(internal)?;
            }
            (id, true)
        }
        None => (
            insert_id(
                db,
                "INSERT INTO dbo.Users (FirstName, LastName, Email, EmailVerified) OUTPUT INSERTED.Id VALUES (@P1, @P2, @P3, 1)",
                &[&names.0, &names.1, &email],
            )
            .await?,
            false,
        ),
    };
    let (client_id, refresh) = apple.unzip();
    let refresh = refresh.map(|token| seal_secret(&state.totp_key, id, token.as_bytes()));
    // Only while that account still has this email: Apple's code swap can take a while
    let linked = db
        .execute(
            "INSERT INTO dbo.UserLogins (UserId, Provider, Subject, AppleClientId, AppleRefreshToken)
             SELECT Id, @P2, @P3, @P4, @P5 FROM dbo.Users WHERE Id = @P1 AND Email = @P6",
            &[&id, &provider, &subject, &client_id, &refresh, &email],
        )
        .await
        .map_err(internal)?
        .total();
    if linked == 0 {
        return Err(email_moved());
    }
    // A new way into an account that was already there: its owner hears about it, as with a new password
    if existing {
        let what = if provider == "apple" {
            t("mail.appleAdded")
        } else {
            t("mail.googleAdded")
        };
        send_security_notice(state, email, what);
    }
    Ok(id)
}

async fn account(db: &mut Db, id: i32) -> ApiResult<Account> {
    let row = one_row(
        db,
        "SELECT Active, IsAdmin, TotpEnabled, SessionVersion, EmailVerified FROM dbo.Users WHERE Id = @P1",
        &[&id],
    )
    .await?
    .ok_or_else(|| internal("user missing"))?;
    Account::from_row(id, &row)
}

// The short-lived secret Apple asks for in place of a password: a JWT signed with our Apple key
fn apple_client_secret(a: &Apple, client_id: &str) -> Result<String, jsonwebtoken::errors::Error> {
    let now = Timestamp::now().as_second();
    let mut header = Header::new(Algorithm::ES256);
    header.kid = Some(a.key_id.clone());
    let claims = serde_json::json!({
        "iss": a.team_id,
        "iat": now,
        "exp": now + 300,
        "aud": "https://appleid.apple.com",
        "sub": client_id,
    });
    encode(&header, &claims, &a.private_key)
}

// Where Apple sends the Android app's sign-ins. Apple has no sign-in sheet there, only a web page, which
// posts its answer to a web address: this one (RepneticAndroid's SocialSignIn.kt)
fn android_return(state: &AppState) -> String {
    format!("{}/api/auth/apple/android", state.frontend_url)
}

// Hands Apple's answer on to the Android app. `package` keeps any other app from taking it, and
// Url escapes what was posted, so it can't add to the address
pub async fn apple_to_android(Form(answer): Form<Vec<(String, String)>>) -> ApiResult<Redirect> {
    let url = reqwest::Url::parse_with_params("intent://apple", &answer).map_err(internal)?;
    Ok(Redirect::to(&format!(
        "{url}#Intent;scheme=repnetic;package=com.jetthomas.repnetic;end"
    )))
}

// Swaps Apple's one-time code for the refresh token, which only lets us revoke the sign-in later
async fn apple_refresh_token(
    state: &AppState,
    a: &Apple,
    client_id: &str,
    code: Option<&str>,
    android: bool,
) -> ApiResult<String> {
    let unfinished = || {
        (
            StatusCode::BAD_GATEWAY,
            t("social.appleUnfinished").to_string(),
        )
    };
    let code = code.ok_or_else(unfinished)?;
    let secret = apple_client_secret(a, client_id).map_err(internal)?;
    let mut form = vec![
        ("client_id", client_id),
        ("client_secret", &secret),
        ("code", code),
        ("grant_type", "authorization_code"),
    ];
    // A code from Apple's web page must be swapped with the address it was issued to
    let address = if android {
        android_return(state)
    } else {
        state.frontend_url.clone()
    };
    if a.web_id.as_deref() == Some(client_id) {
        form.push(("redirect_uri", &address));
    }
    #[derive(Deserialize)]
    struct Reply {
        refresh_token: String,
    }
    let reply: Result<Reply, reqwest::Error> = async {
        state
            .http
            .post(&a.token_url)
            .form(&form)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await
    }
    .await;
    reply.map(|r| r.refresh_token).map_err(|e| {
        eprintln!("apple token error: {e}");
        unfinished()
    })
}

// Tells Apple the member has left, so Repnetic drops off their "Sign in with Apple" list.
// Only logs a failure: the account is already deleted, and that mustn't be undone over this
pub async fn revoke_apple(state: &AppState, client_id: &str, refresh: &str) {
    let Some(a) = &state.apple else {
        eprintln!("apple revoke skipped: Apple sign-in isn't set up");
        return;
    };
    let result = match apple_client_secret(a, client_id) {
        Ok(secret) => state
            .http
            .post(&a.revoke_url)
            .form(&[
                ("client_id", client_id),
                ("client_secret", &secret),
                ("token", refresh),
                ("token_type_hint", "refresh_token"),
            ])
            .send()
            .await
            .and_then(|r| r.error_for_status())
            .map(|_| ())
            .map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    };
    if let Err(e) = result {
        eprintln!("apple revoke error: {e}");
    }
}

// The 409 the website reads as "ask for the password, then send the sign-in again with it"
const LINK_NEEDS_PASSWORD: &str = "social.needsPassword";

// Linking Apple or Google to a confirmed account that has a password needs that password. Whoever
// confirmed the email may not be whoever chose the password (someone signs up with your address and
// you click the link by mistake), and linking must not leave a stranger's password working beside it
pub(crate) async fn check_link_password(
    db: &mut Db,
    existing: Option<&Row>,
    email: &str,
    password: Option<String>,
    ip: IpAddr,
) -> ApiResult<()> {
    let Some(row) = existing else {
        return Ok(());
    };
    if !(col::<bool>(row, "EmailVerified")? && col::<bool>(row, "HasPassword")?) {
        return Ok(());
    }
    let password =
        password.ok_or_else(|| (StatusCode::CONFLICT, t(LINK_NEEDS_PASSWORD).to_string()))?;
    // The login's own check, with its per-account limit: this is a password guess like any other
    let c = Credentials {
        email: email.to_string(),
        password,
        remember: false,
        captcha: None, // Apple or Google's sign-in already showed a person is here
    };
    // verify_credentials finds the account by email again: it must be the one looked up
    if verify_credentials(db, &c, ip).await?.id != col::<i32>(row, "Id")? {
        return Err(email_moved());
    }
    Ok(())
}

pub async fn social_login(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(r): Json<SocialLogin>,
) -> ApiResult<Response> {
    let claims = verify(&state, provider(&state, &r.provider)?, &r.id_token).await?;
    let id = match find_login(&mut db, &r.provider, &claims.sub).await? {
        Some(id) => id,
        None => {
            let email = verified_email(&claims).ok_or_else(|| bad_request(t("social.noEmail")))?;
            // Before Apple's one-time code is swapped: it can't be swapped twice, and the sign-in is
            // sent again once the member has typed the password
            let ip = client_ip(peer.ip(), &headers);
            let existing = owner_of(&mut db, &email).await?;
            check_link_password(&mut db, existing.as_ref(), &email, r.password.clone(), ip).await?;
            let apple = match (&state.apple, r.provider.as_str()) {
                (Some(a), "apple") => Some((
                    claims.aud.clone(),
                    apple_refresh_token(&state, a, &claims.aud, r.code.as_deref(), r.android)
                        .await?,
                )),
                _ => None,
            };
            let names = (
                clean_name(r.first_name.as_deref().or(claims.given_name.as_deref())),
                clean_name(r.last_name.as_deref().or(claims.family_name.as_deref())),
            );
            link_or_create(
                &state,
                &mut db,
                &r.provider,
                &claims.sub,
                &email,
                existing.as_ref(),
                names,
                apple,
            )
            .await?
        }
    };
    let mut member = account(&mut db, id).await?;
    if !member.active {
        if !r.reactivate {
            return Err((StatusCode::FORBIDDEN, t("account.deactivated").into()));
        }
        // As reactivate_account: the version bump keeps tokens from before the deactivation dead
        db.execute(
            "UPDATE dbo.Users SET Active = 1, SessionVersion = SessionVersion + 1 WHERE Id = @P1 AND Active = 0",
            &[&id],
        )
        .await
        .map_err(internal)?;
        member = account(&mut db, id).await?;
    }
    // Apple or Google stands in for the password, not for the 2FA code
    login_or_challenge(&mut db, &state, &member, r.remember).await
}

// Checks it's really the member before they change email, deactivate or delete: their password, or a
// fresh sign-in with an Apple or Google account linked to them. Returns their row, as require_password does
pub async fn confirm_member(
    state: &AppState,
    db: &mut Db,
    user_id: i32,
    ip: IpAddr,
    c: Confirmation,
) -> ApiResult<Row> {
    let (Some(name), Some(token)) = (c.provider, c.id_token) else {
        return require_password(db, user_id, ip, c.password).await;
    };
    let claims = verify(state, provider(state, &name)?, &token).await?;
    if find_login(db, &name, &claims.sub).await? != Some(user_id) {
        return Err(bad_request(t("social.otherAccount")));
    }
    member_row(db, user_id).await
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use axum::response::IntoResponse;
    use jsonwebtoken::DecodingKey;
    use serde_json::{Value, json};

    // Made for these tests only and used nowhere else: one RSA key stands in for Apple's and Google's
    // signing keys, one P-256 key for Repnetic's Apple key (the .p8 file)
    pub const RSA_KEY: &str = include_str!("test_keys/rsa.pem");
    pub const RSA_N: &str = include_str!("test_keys/rsa-n.txt");
    pub const EC_KEY: &str = include_str!("test_keys/ec.pem");
    const EC_PUBLIC: &str = include_str!("test_keys/ec-pub.pem");

    // The test key as a published key set, the way Apple and Google publish theirs
    pub fn key_set() -> Value {
        json!({ "keys": [{ "kty": "RSA", "kid": "test-key", "use": "sig", "alg": "RS256", "n": RSA_N.trim(), "e": "AQAB" }] })
    }

    // An ID token signed with the test key; `claims` are added to (or override) a valid token's
    pub fn id_token(iss: &str, aud: &str, sub: &str, claims: Value) -> String {
        let now = Timestamp::now().as_second();
        let mut body = json!({
            "iss": iss,
            "aud": aud,
            "sub": sub,
            "iat": now,
            "exp": now + 600,
        });
        for (k, v) in claims.as_object().unwrap() {
            body[k] = v.clone();
        }
        let mut header = Header::new(Algorithm::RS256);
        header.kid = Some("test-key".into());
        encode(
            &header,
            &body,
            &EncodingKey::from_rsa_pem(RSA_KEY.as_bytes()).unwrap(),
        )
        .unwrap()
    }

    fn google() -> Provider {
        Provider::google(vec!["our-web-id".into()], String::new())
    }

    fn keys() -> JwkSet {
        serde_json::from_value(key_set()).unwrap()
    }

    #[test]
    fn only_a_genuine_unexpired_token_for_our_app_is_accepted() {
        let iss = "https://accounts.google.com";
        let ok = id_token(iss, "our-web-id", "g-1", json!({}));
        assert_eq!(check_id_token(&ok, &keys(), &google()).unwrap().sub, "g-1");
        // Google's issuer is written both ways
        let bare = id_token("accounts.google.com", "our-web-id", "g-1", json!({}));
        assert!(check_id_token(&bare, &keys(), &google()).is_some());

        let refused = [
            (
                "another app's",
                id_token(iss, "someone-else", "g-1", json!({})),
            ),
            (
                "another issuer's",
                id_token("https://appleid.apple.com", "our-web-id", "g-1", json!({})),
            ),
            (
                "expired",
                id_token(iss, "our-web-id", "g-1", json!({ "exp": 1_000_000 })),
            ),
            // Still unexpired, but made an hour ago: a copy left behind, not a fresh sign-in
            (
                "made too long ago",
                id_token(
                    iss,
                    "our-web-id",
                    "g-1",
                    json!({ "iat": Timestamp::now().as_second() - 3600 }),
                ),
            ),
            (
                "no iat",
                id_token(iss, "our-web-id", "g-1", json!({ "iat": null })),
            ),
        ];
        for (what, token) in refused {
            assert!(
                check_id_token(&token, &keys(), &google()).is_none(),
                "{what}"
            );
        }

        // A key that isn't in the published set
        let mut header = Header::new(Algorithm::RS256);
        header.kid = Some("unknown".into());
        let claims = json!({ "iss": iss, "aud": "our-web-id", "sub": "g-1", "exp": Timestamp::now().as_second() + 600 });
        let rsa = EncodingKey::from_rsa_pem(RSA_KEY.as_bytes()).unwrap();
        let unknown_kid = encode(&header, &claims, &rsa).unwrap();
        assert!(check_id_token(&unknown_kid, &keys(), &google()).is_none());

        // Forged: signed with a shared secret instead, the public key's text as the secret
        let mut hs = Header::new(Algorithm::HS256);
        hs.kid = Some("test-key".into());
        let forged = encode(
            &hs,
            &claims,
            &EncodingKey::from_secret(RSA_N.as_bytes()).unwrap(),
        )
        .unwrap();
        assert!(check_id_token(&forged, &keys(), &google()).is_none());

        // Someone else's claims under this token's signature
        let other = id_token(iss, "our-web-id", "someone-else", json!({}));
        let parts = |t: &str| t.split('.').map(String::from).collect::<Vec<_>>();
        let (ok, other) = (parts(&ok), parts(&other));
        let tampered = format!("{}.{}.{}", ok[0], other[1], ok[2]);
        assert!(check_id_token(&tampered, &keys(), &google()).is_none());
    }

    fn claims(email: Option<&str>, verified: Option<Value>) -> IdClaims {
        IdClaims {
            sub: "s".into(),
            aud: "a".into(),
            iat: 0,
            email: email.map(Into::into),
            email_verified: verified,
            given_name: None,
            family_name: None,
        }
    }

    #[test]
    fn an_email_counts_only_when_the_service_vouches_for_it() {
        let email = Some("Ann@Example.com");
        assert_eq!(
            verified_email(&claims(email, Some(json!(true)))).as_deref(),
            Some("ann@example.com")
        );
        assert!(verified_email(&claims(email, Some(json!("true")))).is_some());
        assert!(verified_email(&claims(email, Some(json!(false)))).is_none());
        assert!(verified_email(&claims(email, Some(json!("false")))).is_none());
        assert!(verified_email(&claims(email, None)).is_none());
        assert!(verified_email(&claims(None, Some(json!(true)))).is_none());
        assert!(verified_email(&claims(Some("not-an-email"), Some(json!(true)))).is_none());
    }

    #[test]
    fn names_are_trimmed_and_bad_ones_dropped() {
        assert_eq!(clean_name(Some("  Ann ")).as_deref(), Some("Ann"));
        assert_eq!(clean_name(Some("   ")), None);
        assert_eq!(clean_name(Some("A\u{0}nn")), None);
        assert_eq!(clean_name(Some(&"x".repeat(101))), None);
        assert_eq!(clean_name(None), None);
    }

    #[test]
    fn the_apple_client_secret_is_signed_with_our_key_for_that_app() {
        let a = Apple::new(
            "com.barmetric.app".into(),
            None,
            "TEAM123".into(),
            "KEY123".into(),
            EncodingKey::from_ec_pem(EC_KEY.as_bytes()).unwrap(),
        );
        let secret = apple_client_secret(&a, "com.barmetric.app").unwrap();
        assert_eq!(
            decode_header(&secret).unwrap().kid.as_deref(),
            Some("KEY123")
        );
        let mut rules = Validation::new(Algorithm::ES256);
        rules.set_audience(&["https://appleid.apple.com"]);
        let c = decode::<Value>(
            &secret,
            &DecodingKey::from_ec_pem(EC_PUBLIC.as_bytes()).unwrap(),
            &rules,
        )
        .unwrap()
        .claims;
        assert_eq!(c["iss"], "TEAM123");
        assert_eq!(c["sub"], "com.barmetric.app");
    }

    #[tokio::test]
    async fn apples_answer_reaches_the_android_app_and_cant_change_where_it_goes() {
        let posted = [
            ("state", "s1"),
            ("code", "c.0+/="),
            ("user", "{\"name\":{\"firstName\":\"Zoë\"}}"),
            ("x", "#Intent;package=evil.app;end\r\nSet-Cookie: a=b"),
        ];
        let answer = posted.map(|(k, v)| (k.to_string(), v.to_string())).to_vec();
        let res = apple_to_android(Form(answer))
            .await
            .unwrap()
            .into_response();
        assert_eq!(res.status(), StatusCode::SEE_OTHER);
        let to = res.headers()["location"].to_str().unwrap();
        let (sent, app) = to.split_once('#').unwrap();
        assert_eq!(
            app,
            "Intent;scheme=repnetic;package=com.jetthomas.repnetic;end"
        );
        let url = reqwest::Url::parse(sent).unwrap();
        assert_eq!((url.scheme(), url.host_str()), ("intent", Some("apple")));
        let read: Vec<_> = url.query_pairs().collect();
        assert!(read.iter().map(|(k, v)| (&**k, &**v)).eq(posted));
    }
}
