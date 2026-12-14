use axum::{
    Json,
    http::{
        HeaderMap,
        header::{COOKIE, SET_COOKIE},
    },
    response::{IntoResponse, Response},
};
use chrono::Utc;
use jsonwebtoken::{DecodingKey, EncodingKey, Header, Validation, decode, encode};
use serde::{Deserialize, Serialize};
use tiberius::Row;

use crate::models::{Claims, LoginResponse};
use crate::state::{ApiResult, internal};

// Each token kind is signed with its own key, so one kind can never pass as another
pub fn sign(
    user_id: i32,
    ver: i32,
    key: &[u8],
    ttl: chrono::Duration,
) -> Result<String, jsonwebtoken::errors::Error> {
    let claims = Claims {
        sub: user_id.to_string(),
        exp: (Utc::now() + ttl).timestamp() as usize,
        ver,
        birth_date: None,
    };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(key))
}

pub fn make_token(
    user_id: i32,
    session_version: i32,
    secret: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    sign(
        user_id,
        session_version,
        secret.as_bytes(),
        chrono::Duration::hours(1),
    )
}

// Labelled like every other kind: a member with no password has an empty hash, and the bare
// `secret` + "" would be the access token's key, letting a login token pass as an admin reset link.
// The email too: a link mailed to an address the account has since moved away from stops working
pub fn reset_key(secret: &str, email: &str, password_hash: &str) -> Vec<u8> {
    format!("{secret}:reset:{email}:{password_hash}").into_bytes()
}

// Different from the admin key, so the server can tell the two kinds of link apart
pub fn self_reset_key(secret: &str, email: &str, password_hash: &str) -> Vec<u8> {
    format!("{secret}:reset-self:{email}:{password_hash}").into_bytes()
}

pub fn make_reset_token(
    user_id: i32,
    secret: &str,
    email: &str,
    password_hash: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    sign(
        user_id,
        0,
        &reset_key(secret, email, password_hash),
        chrono::Duration::minutes(15),
    )
}

// A member's own "Forgot password?" link
pub fn make_self_reset_token(
    user_id: i32,
    secret: &str,
    email: &str,
    password_hash: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    sign(
        user_id,
        0,
        &self_reset_key(secret, email, password_hash),
        chrono::Duration::minutes(15),
    )
}

pub fn refresh_key(secret: &str) -> Vec<u8> {
    format!("{secret}:refresh").into_bytes()
}

// ver = SessionVersion, so logout, a password reset or a 2FA change also kills this cookie
pub fn make_refresh_token(
    user_id: i32,
    session_version: i32,
    secret: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    sign(
        user_id,
        session_version,
        &refresh_key(secret),
        chrono::Duration::days(30),
    )
}

// HttpOnly: JavaScript can't read it. SameSite=Strict: other sites can't make the browser send it.
// Path=/api/auth: it's only sent to the auth routes, not with every request
pub fn refresh_cookie(token: &str) -> String {
    format!("refresh={token}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=2592000")
}

pub const CLEAR_REFRESH: &str =
    "refresh=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0";

// Reads one cookie from the Cookie header
pub fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get(COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|kv| kv.trim().strip_prefix(name)?.strip_prefix('='))
}

pub fn challenge_key(secret: &str) -> Vec<u8> {
    format!("{secret}:2fa").into_bytes()
}

pub fn make_challenge(user_id: i32, secret: &str) -> Result<String, jsonwebtoken::errors::Error> {
    sign(
        user_id,
        0,
        &challenge_key(secret),
        chrono::Duration::minutes(5),
    )
}

pub fn verify_key(secret: &str) -> Vec<u8> {
    format!("{secret}:verify").into_bytes()
}

pub fn make_verify_token(
    user_id: i32,
    birth_date: Option<chrono::NaiveDate>,
    secret: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    let claims = Claims {
        sub: user_id.to_string(),
        exp: (Utc::now() + chrono::Duration::hours(24)).timestamp() as usize,
        ver: 0,
        birth_date,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(&verify_key(secret)),
    )
}

// The member and the date of birth from a confirm link; None if it is forged or expired
pub fn read_verify_token(token: &str, secret: &str) -> Option<(i32, Option<chrono::NaiveDate>)> {
    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(&verify_key(secret)),
        &Validation::default(),
    )
    .ok()?
    .claims;
    Some((claims.sub.parse().ok()?, claims.birth_date))
}

// An email-change link, mailed to the new address: whose, and the change it makes. ver is the
// SessionVersion when it was asked for: using it bumps that, so it works once, and a log out,
// password change or reactivation since also ends it
#[derive(Serialize, Deserialize)]
pub struct EmailChange {
    pub sub: i32,
    pub exp: usize,
    pub ver: i32,
    pub from: String,
    pub to: String,
}

fn email_key(secret: &str) -> Vec<u8> {
    format!("{secret}:email").into_bytes()
}

pub fn make_email_token(
    user_id: i32,
    session_version: i32,
    from: &str,
    to: &str,
    secret: &str,
) -> Result<String, jsonwebtoken::errors::Error> {
    let claims = EmailChange {
        sub: user_id,
        exp: (Utc::now() + chrono::Duration::hours(1)).timestamp() as usize,
        ver: session_version,
        from: from.into(),
        to: to.into(),
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(&email_key(secret)),
    )
}

// None if forged or expired. A used link still reads: the change itself checks `ver` is current
pub fn read_email_token(token: &str, secret: &str) -> Option<EmailChange> {
    decode::<EmailChange>(
        token,
        &DecodingKey::from_secret(&email_key(secret)),
        &Validation::default(),
    )
    .ok()
    .map(|d| d.claims)
}

// The user id and session version from a token signed with `key`; None if it is forged or expired
pub fn read_token(token: &str, key: &[u8]) -> Option<(i32, i32)> {
    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(key),
        &Validation::default(),
    )
    .ok()?
    .claims;
    Some((claims.sub.parse().ok()?, claims.ver))
}

// True when the account is active and the token was made after the last logout
pub fn session_valid(row: &Row, ver: i32) -> bool {
    row.get::<bool, _>("Active") == Some(true) && row.get::<i32, _>("SessionVersion") == Some(ver)
}

// Adds the "Stay logged in" cookie to a response when `set` is true, and clears it when not
pub fn with_refresh_cookie(
    resp: Json<LoginResponse>,
    set: bool,
    id: i32,
    session_version: i32,
    secret: &str,
) -> ApiResult<Response> {
    if !set {
        // Drops a "Stay logged in" someone else left on this browser (a shared phone): renewing
        // this session in an hour would otherwise use their cookie and sign in as them
        return Ok(([(SET_COOKIE, CLEAR_REFRESH)], resp).into_response());
    }
    let refresh = make_refresh_token(id, session_version, secret).map_err(internal)?;
    Ok(([(SET_COOKIE, refresh_cookie(&refresh))], resp).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    use serde::Serialize;

    use totp_rs::Secret;

    use crate::passwords::{decode_secret, make_totp};

    #[test]
    fn reset_token_only_works_with_the_hash_it_was_made_for() {
        let token = make_reset_token(7, "secret", "a@b.com", "old-hash").unwrap();
        let check = |email: &str, hash: &str| {
            decode::<Claims>(
                &token,
                &DecodingKey::from_secret(&reset_key("secret", email, hash)),
                &Validation::default(),
            )
        };
        assert_eq!(check("a@b.com", "old-hash").unwrap().claims.sub, "7");
        assert!(
            check("a@b.com", "new-hash").is_err(),
            "link must die once the password changes"
        );
        assert!(
            check("new@b.com", "old-hash").is_err(),
            "and once the account moves to another email"
        );
        // a reset token must not pass as a login token
        assert!(
            decode::<Claims>(
                &token,
                &DecodingKey::from_secret(b"secret"),
                &Validation::default()
            )
            .is_err()
        );
    }

    #[test]
    fn an_email_link_reads_back_and_is_no_other_kind_of_token() {
        let link = make_email_token(7, 3, "old@a.com", "new@a.com", "secret").unwrap();
        let change = read_email_token(&link, "secret").unwrap();
        assert_eq!(
            (
                change.sub,
                change.ver,
                change.from.as_str(),
                change.to.as_str()
            ),
            (7, 3, "old@a.com", "new@a.com")
        );
        assert!(read_email_token(&link, "other-secret").is_none(), "forged");
        assert_eq!(read_token(&link, b"secret"), None, "not a login token");
        let login = make_token(7, 0, "secret").unwrap();
        assert!(read_email_token(&login, "secret").is_none());
    }

    #[test]
    fn a_confirm_link_carries_the_birth_date_and_is_no_login_token() {
        let date = chrono::NaiveDate::from_ymd_opt(1990, 5, 17);
        let link = make_verify_token(7, date, "secret").unwrap();
        assert_eq!(read_verify_token(&link, "secret"), Some((7, date)));
        assert_eq!(read_token(&link, b"secret"), None);
        let login = make_token(7, 0, "secret").unwrap();
        assert_eq!(read_verify_token(&login, "secret"), None);
        let plain = make_verify_token(7, None, "secret").unwrap();
        assert_eq!(read_verify_token(&plain, "secret"), Some((7, None)));
    }

    #[test]
    fn challenge_is_not_a_login_token_and_totp_round_trips() {
        let challenge = make_challenge(7, "secret").unwrap();
        let as_login = decode::<Claims>(
            &challenge,
            &DecodingKey::from_secret(b"secret"),
            &Validation::default(),
        );
        assert!(as_login.is_err(), "a challenge must not log anyone in");

        let base32 = make_totp(Secret::generate_secret().to_bytes().unwrap(), "a@b.com")
            .unwrap()
            .get_secret_base32();
        let totp = make_totp(decode_secret(&base32).unwrap(), "a@b.com").unwrap();
        assert!(
            totp.check_current(&totp.generate_current().unwrap())
                .unwrap()
        );
        assert!(make_totp(Secret::generate_secret().to_bytes().unwrap(), "a:b@c.com").is_ok());
    }

    #[test]
    fn login_token_carries_session_version() {
        let token = make_token(7, 3, "secret").unwrap();
        let claims = decode::<Claims>(
            &token,
            &DecodingKey::from_secret(b"secret"),
            &Validation::default(),
        )
        .unwrap()
        .claims;
        assert_eq!(claims.ver, 3);
        // tokens made before this field existed read as version 0, the column's default
        #[derive(Serialize)]
        struct OldClaims {
            sub: String,
            exp: usize,
        }
        let old_claims = OldClaims {
            sub: "7".into(),
            exp: 4_000_000_000,
        };
        let old = encode(
            &Header::default(),
            &old_claims,
            &EncodingKey::from_secret(b"secret"),
        )
        .unwrap();
        let claims = decode::<Claims>(
            &old,
            &DecodingKey::from_secret(b"secret"),
            &Validation::default(),
        )
        .unwrap()
        .claims;
        assert_eq!(claims.ver, 0);
    }

    #[test]
    fn a_login_without_stay_logged_in_clears_any_old_cookie() {
        let login = |remember| {
            with_refresh_cookie(Json(LoginResponse::default()), remember, 7, 0, "secret").unwrap()
        };
        assert_eq!(login(false).headers()[SET_COOKIE], CLEAR_REFRESH);
        let kept = login(true);
        let set = kept.headers()[SET_COOKIE].to_str().unwrap();
        assert!(
            set.starts_with("refresh=ey") && set.contains("Max-Age=2592000"),
            "{set}"
        );
    }

    #[test]
    fn cookie_parser_finds_only_the_named_cookie() {
        let mut h = HeaderMap::new();
        h.insert(
            COOKIE,
            "theme=dark; refresh=abc.def; refreshx=nope"
                .parse()
                .unwrap(),
        );
        assert_eq!(cookie(&h, "refresh"), Some("abc.def"));
        assert_eq!(cookie(&h, "missing"), None);
    }
}
