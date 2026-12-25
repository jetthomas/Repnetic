use std::{net::SocketAddr, sync::Arc};

use axum::{
    Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    response::Response,
};
use totp_rs::Secret;

use crate::auth::{finish_login, member_row, require_password};
use crate::extractors::AuthUser;
use crate::models::{
    CodeRequest, DisableRequest, PasswordOnly, RecoveryCodes, TotpSetup, VerifyRequest,
};
use crate::passwords::{
    decode_secret, hash_password, make_totp, recovery_code, seal_secret, totp_for, use_totp_code,
};
use crate::state::{
    ApiResult, AppState, Conn, Db, all_rows, allow, bad_request, client_ip, col, internal, one_row,
    send_security_notice,
};
use crate::text::t;
use crate::tokens::{challenge_key, make_token, read_token};

pub async fn totp_setup(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<PasswordOnly>, // Json must be the last argument
) -> ApiResult<Json<TotpSetup>> {
    let ip = client_ip(peer.ip(), &headers);
    let row = require_password(&mut db, user_id, ip, r.password).await?;
    let email: &str = col(&row, "Email")?;
    let enabled: bool = row.get("TotpEnabled").unwrap_or(false);
    if enabled {
        return Err((StatusCode::CONFLICT, t("twoFactor.alreadyOn").into()));
    }

    let bytes = Secret::generate().as_bytes().to_vec();
    let sealed = seal_secret(&state.totp_key, user_id, &bytes);
    let totp = make_totp(bytes, email).map_err(internal)?;
    let secret = totp.secret().to_base32();
    let qr = totp.to_qr_base64().map_err(internal)?;

    // Saved but NOT enabled: totp_confirm switches it on once the user proves they scanned it
    db.execute(
        "UPDATE dbo.Users SET TotpSecret = @P1 WHERE Id = @P2",
        &[&sealed, &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(Json(TotpSetup { qr, secret }))
}

pub async fn totp_confirm(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<CodeRequest>,
) -> ApiResult<Json<RecoveryCodes>> {
    let row = member_row(&mut db, user_id).await?;
    // This route has no rate limit, so it must not become a way to guess codes on a 2FA account
    if row.get::<bool, _>("TotpEnabled") == Some(true) {
        return Err((StatusCode::CONFLICT, t("twoFactor.alreadyOn").into()));
    }
    let email: &str = col(&row, "Email")?;
    let secret: &str = row
        .get("TotpSecret")
        .ok_or_else(|| bad_request(t("twoFactor.startFirst")))?;

    let totp = totp_for(&state.totp_key, user_id, secret, email)?;
    if totp.check_current(&r.code).is_none() {
        return Err(bad_request(t("passwords.badCode")));
    }
    // Codes first, so a failure here leaves 2FA off rather than on with no way back in.
    // Only hashes are stored; the plain codes exist only in this one response
    db.execute(
        "DELETE FROM dbo.RecoveryCodes WHERE UserId = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    let codes: Vec<String> = (0..10).map(|_| recovery_code()).collect();
    for code in &codes {
        let hash = hash_password(code.clone()).await?;
        db.execute(
            "INSERT INTO dbo.RecoveryCodes (UserId, CodeHash) VALUES (@P1, @P2)",
            &[&user_id, &hash],
        )
        .await
        .map_err(internal)?;
    }
    // Signs out every session, including this one: they were made without a code.
    // This device just proved a code, so it gets a new token (no cookie: the page signs out
    // once the codes are saved). Without it, any request before then would log it out and lose the codes
    let new_version: i32 = one_row(
        &mut db,
        "UPDATE dbo.Users SET TotpEnabled = 1, SessionVersion = SessionVersion + 1 OUTPUT INSERTED.SessionVersion WHERE Id = @P1",
        &[&user_id],
    )
    .await?
    .and_then(|r| r.get(0))
    .ok_or_else(|| internal("update returned no version"))?;
    send_security_notice(&state, email, t("mail.twoFactorOn"));
    let access_token = make_token(user_id, new_version, &state.jwt_secret).map_err(internal)?;
    Ok(Json(RecoveryCodes {
        codes,
        access_token,
    }))
}

pub async fn totp_verify(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    Json(r): Json<VerifyRequest>,
) -> ApiResult<Response> {
    let expired = || {
        (
            StatusCode::UNAUTHORIZED,
            t("twoFactor.loginExpired").to_string(),
        )
    };
    let (id, _) =
        read_token(&r.challenge, &challenge_key(&state.jwt_secret)).ok_or_else(expired)?;
    // Counted per user, not per IP, so an attacker with the password can't spread guesses out:
    // 5 tries, then one more each minute
    if !allow(&mut db, &format!("totp:{id}"), 60, 5).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            t("shared.triesMinute").into(),
        ));
    }

    let row = one_row(
        &mut db,
        "SELECT Email, TotpSecret, IsAdmin, SessionVersion, Active FROM dbo.Users WHERE Id = @P1",
        &[&id],
    )
    .await?
    .ok_or_else(expired)?;
    // Deactivated in the minutes between the password and the code
    if row.get::<bool, _>("Active") != Some(true) {
        return Err(expired());
    }
    let email: &str = col(&row, "Email")?;
    let secret: &str = row.get("TotpSecret").ok_or_else(expired)?;
    let is_admin: bool = row.get("IsAdmin").unwrap_or(false);
    let session_version: i32 = col(&row, "SessionVersion")?;

    let totp = totp_for(&state.totp_key, id, secret, email)?;
    use_totp_code(&mut db, id, &totp, &r.code).await?;
    finish_login(
        &mut db,
        &state,
        id,
        is_admin,
        session_version,
        true,
        r.remember,
    )
    .await
}

pub async fn totp_disable(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<DisableRequest>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    let row = require_password(&mut db, user_id, ip, r.password).await?;
    let secret: &str = match (row.get::<bool, _>("TotpEnabled"), row.get("TotpSecret")) {
        (Some(true), Some(secret)) => secret,
        _ => return Err((StatusCode::CONFLICT, t("twoFactor.alreadyOff").into())),
    };
    let email: &str = col(&row, "Email")?;
    let totp = totp_for(&state.totp_key, user_id, secret, email)?;
    use_totp_code(&mut db, user_id, &totp, &r.code).await?;
    // Signs out every session, like turning it on does
    db.execute(
        "UPDATE dbo.Users SET TotpEnabled = 0, TotpSecret = NULL, LastTotpStep = NULL, TotpFailures = 0, SessionVersion = SessionVersion + 1 WHERE Id = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    db.execute(
        "DELETE FROM dbo.RecoveryCodes WHERE UserId = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    send_security_notice(&state, email, t("mail.twoFactorOff"));
    Ok(StatusCode::OK)
}

// Seals the 2FA secrets saved before they were sealed: plain base32, 32 characters (sealed ones are 64).
// main() runs it at every start; once every old one is sealed it finds none. Returns how many it sealed
pub async fn seal_old_secrets(state: &AppState, db: &mut Db) -> ApiResult<usize> {
    let rows = all_rows(
        db,
        "SELECT Id, TotpSecret FROM dbo.Users WHERE LEN(TotpSecret) = 32",
        &[],
    )
    .await?;
    for r in &rows {
        let id: i32 = col(r, "Id")?;
        let plain: &str = col(r, "TotpSecret")?;
        let sealed = seal_secret(
            &state.totp_key,
            id,
            &decode_secret(plain).map_err(internal)?,
        );
        // Only while it's still the plain one, so a fresh setup saved meanwhile is kept
        db.execute(
            "UPDATE dbo.Users SET TotpSecret = @P1 WHERE Id = @P2 AND TotpSecret = @P3",
            &[&sealed, &id, &plain],
        )
        .await
        .map_err(internal)?;
    }
    Ok(rows.len())
}
