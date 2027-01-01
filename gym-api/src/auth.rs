use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
};

use axum::{
    Json,
    extract::{ConnectInfo, Query, State},
    http::{
        HeaderMap, StatusCode,
        header::{SET_COOKIE, USER_AGENT},
    },
    response::{IntoResponse, Response},
};
use jsonwebtoken::dangerous::insecure_decode_claims;

use crate::billing::{can_join, current_status};
use crate::captcha::check_captcha;
use crate::extractors::{Account, AuthUser, has_plus, verify_credentials};
use crate::models::{
    BirthDateAnswer, Claims, Confirmation, Credentials, EmailChangeRequest, ForgotRequest,
    LanguageChoice, LoginResponse, NameChange, NewAvatar, NewUser, Notice, PasswordChange,
    PrivacyAcceptance, Profile, ProfileQuery, ResetRequest, SupportMessage, TokenRequest,
};
use crate::nutrition::sane;
use crate::passwords::{
    check_password, fits, hash_password, open_secret, password_matches, plain, totp_for,
    use_totp_code, valid_email,
};
use crate::social::{confirm_member, revoke_apple};
use crate::state::{
    ApiResult, AppState, Conn, Db, all_rows, allow, bad_request, batch, client_ip, col, connect,
    count_rows, internal, last_visit, may_mail, may_try_password, may_write_in, no_database,
    one_row, record, send_mail, send_mail_reply_to, send_security_notice, send_verify_mail,
    set_user,
};
use crate::text::{Language, fill, now, speaking, t};
use crate::tokens::{
    CLEAR_REFRESH, cookie, make_challenge, make_email_token, make_self_reset_token, make_token,
    read_email_token, read_token, refresh_key, reset_key, self_reset_key, session_valid,
    verify_key, with_refresh_cookie,
};
use tiberius::Row;

pub async fn register(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(c): Json<NewUser>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    check_captcha(&state, c.captcha.as_deref(), ip).await?;
    let first_name = c.first_name.trim();
    let last_name = c.last_name.trim();
    check_names(first_name, last_name)?;
    check_age(c.birth_date).map_err(bad_request)?;
    if !valid_email(&c.email) || !fits(&c.email, 256) {
        return Err(bad_request(t("account.badEmail")));
    }
    check_password(&c.password, &[&c.email, first_name, last_name]).map_err(bad_request)?;
    let hash = hash_password(c.password.clone()).await?;
    let email = c.email.to_lowercase();
    // The duplicate-email error can surface from either await, so both feed one match
    let inserted = match db
        .query(
            // The date of birth waits on the account until the email is confirmed (verify_email)
            "INSERT INTO dbo.Users (FirstName, LastName, Email, PasswordHash, PendingBirthDate, MarketingOptInAt)
             OUTPUT INSERTED.Id VALUES (@P1, @P2, @P3, @P4, @P5, IIF(@P6 = 1, SYSUTCDATETIME(), NULL))",
            &[&first_name, &last_name, &email, &hash, &c.birth_date, &c.marketing],
        )
        .await
    {
        Ok(stream) => stream.into_row().await,
        Err(e) => Err(e),
    };

    match inserted {
        Ok(row) => {
            let id: i32 = row
                .and_then(|r| r.get(0))
                .ok_or_else(|| internal("insert returned no Id"))?;
            send_verify_mail(&state, &mut db, email.clone(), id, ip).await?;
            Ok(StatusCode::OK)
        }
        // 2627 / 2601 = unique constraint violated, so the email already exists.
        // Answer exactly as for a new account, so sign-up can't reveal who's a member
        Err(tiberius::error::Error::Server(e)) if e.code() == 2627 || e.code() == 2601 => {
            if may_mail(&mut db, "mail", &email, ip).await? {
                send_mail(
                    state.clone(),
                    email.clone(),
                    t("mail.takenSubject"),
                    t("mail.taken").into(),
                );
            }
            Ok(StatusCode::OK)
        }
        Err(e) => Err(internal(e)),
    }
}

// Repnetic is for people aged 16 and over (the privacy policy's Age section). A day's leeway on
// today, for members whose date is ahead of UTC's
pub fn check_age(birth_date: chrono::NaiveDate) -> Result<(), &'static str> {
    let today = chrono::Utc::now().date_naive() + chrono::Duration::days(1);
    if !sane(birth_date) || birth_date > today {
        return Err(t("account.badBirthDate"));
    }
    if birth_date + chrono::Months::new(16 * 12) > today {
        return Err(t("account.tooYoung"));
    }
    Ok(())
}

// Trimmed names, as sign-up and the Account screen take them
fn check_names(first_name: &str, last_name: &str) -> ApiResult<()> {
    if first_name.is_empty() || last_name.is_empty() {
        return Err(bad_request(t("account.namesNeeded")));
    }
    if !fits(first_name, 100) || !fits(last_name, 100) {
        return Err(bad_request(t("account.namesTooLong")));
    }
    if !plain(first_name, false) || !plain(last_name, false) {
        return Err(bad_request(t("shared.hiddenInNames")));
    }
    Ok(())
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(c): Json<Credentials>,
) -> ApiResult<Response> {
    let ip = client_ip(peer.ip(), &headers);
    check_captcha(&state, c.captcha.as_deref(), ip).await?;
    let account = verify_credentials(&mut db, &c, ip).await?;
    // Checked after the password so a stranger can't probe which emails are deactivated
    if !account.active {
        return Err((StatusCode::FORBIDDEN, t("account.deactivated").into()));
    }
    if !account.email_verified {
        send_verify_mail(&state, &mut db, c.email.to_lowercase(), account.id, ip).await?;
        // 409, not 403: the frontend reads 403 as "deactivated"
        return Err((StatusCode::CONFLICT, t("account.checkEmail").into()));
    }
    login_or_challenge(&mut db, &state, &account, c.remember).await
}

// After the password, or Apple or Google: a member with 2FA on gets a challenge to answer with
// their code, anyone else is logged in now
pub async fn login_or_challenge(
    db: &mut Db,
    state: &AppState,
    account: &Account,
    remember: bool,
) -> ApiResult<Response> {
    if account.totp_enabled {
        let challenge = make_challenge(account.id, &state.jwt_secret).map_err(internal)?;
        return Ok(Json(LoginResponse {
            challenge: Some(challenge),
            ..Default::default()
        })
        .into_response());
    }
    finish_login(
        db,
        state,
        account.id,
        account.is_admin,
        account.session_version,
        false,
        remember,
    )
    .await
}

// The last steps of every login: record it, make the token, and set the cookie if asked
pub async fn finish_login(
    db: &mut Db,
    state: &AppState,
    id: i32,
    is_admin: bool,
    session_version: i32,
    two_factor: bool,
    remember: bool,
) -> ApiResult<Response> {
    // Read before recording this login, or "last login" would be this one
    let (last_login, failed_since) = last_visit(db, id).await?;
    record(db, id, "login").await?;
    let token = make_token(id, session_version, &state.jwt_secret).map_err(internal)?;
    let resp = Json(LoginResponse {
        access_token: Some(token),
        is_admin,
        two_factor,
        last_login,
        failed_since,
        ..Default::default()
    });
    with_refresh_cookie(resp, remember, id, session_version, &state.jwt_secret)
}

// Always answers 200, so it can't be used to find out who has an account
pub async fn forgot_password(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(r): Json<ForgotRequest>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    check_captcha(&state, r.captcha.as_deref(), ip).await?;
    let email = r.email.to_lowercase();
    let row = one_row(
        &mut db,
        "SELECT Id, Email, PasswordHash, Active, Language FROM dbo.Users WHERE Email = @P1",
        &[&email],
    )
    .await?;
    // Spent whether or not the account exists, so the extra query's time doesn't tell them apart
    // (an address longer than Users.Email can't be anyone's). The answer is the same either way,
    // so the cap reveals nothing
    let may = fits(&email, 256) && may_mail(&mut db, "forgot", &email, ip).await?;
    if let Some(row) = row
        && may
    {
        let id: i32 = col(&row, "Id")?;
        // The stored email, as reset_password checks it (= also matches the typed one with spaces after)
        let token = make_self_reset_token(
            id,
            &state.jwt_secret,
            col(&row, "Email")?,
            password_hash(&row),
        )
        .map_err(internal)?;
        // A deactivated member gets the link too: reactivating needs the password they've forgotten
        let text = if col(&row, "Active")? {
            "mail.reset"
        } else {
            "mail.resetDeactivated"
        };
        let link = format!("{}/#reset={token}", state.frontend_url);
        // Whoever asks may be on a new phone, still in English
        speaking(Language::saved(&row).or(Some(now())), || {
            send_mail(
                state.clone(),
                email,
                t("mail.resetSubject"),
                fill(text, &[("link", &link)]),
            )
        });
    }
    Ok(StatusCode::OK)
}

// Which reset link a token is: Some(true) = an admin's (turns 2FA off), Some(false) = the member's
// own "Forgot password?" link (still needs the 2FA code), None = forged, expired or already used
fn reset_kind(token: &str, secret: &str, email: &str, password_hash: &str) -> Option<bool> {
    if read_token(token, &reset_key(secret, email, password_hash)).is_some() {
        Some(true)
    } else if read_token(token, &self_reset_key(secret, email, password_hash)).is_some() {
        Some(false)
    } else {
        None
    }
}

pub async fn reset_password(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    Json(r): Json<ResetRequest>,
) -> ApiResult<StatusCode> {
    let invalid = || bad_request(t("account.badResetLink"));
    // Unchecked read, only to find whose key to check with: reset_kind below checks it properly
    let unverified: Claims = insecure_decode_claims(&r.token).map_err(|_| invalid())?;
    let id: i32 = unverified.sub.parse().map_err(|_| invalid())?;
    let row = one_row(
        &mut db,
        "SELECT PasswordHash, Email, FirstName, LastName, TotpEnabled, TotpSecret FROM dbo.Users WHERE Id = @P1",
        &[&id],
    )
    .await?
    .ok_or_else(invalid)?;
    let email: &str = col(&row, "Email")?;
    let by_admin =
        reset_kind(&r.token, &state.jwt_secret, email, password_hash(&row)).ok_or_else(invalid)?;
    check_password(&r.password, &own_words(&row)).map_err(bad_request)?;

    // A self-service reset must not get around 2FA, so it needs the current code
    if !by_admin && row.get::<bool, _>("TotpEnabled") == Some(true) {
        let code = r.code.as_deref().ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                t("account.codeToFinish").to_string(),
            )
        })?;
        let totp = totp_for(&state.totp_key, id, col(&row, "TotpSecret")?, email)?;
        use_totp_code(&mut db, id, &totp, code).await?;
    }
    let hash = hash_password(r.password).await?;
    // Bumping SessionVersion signs out every existing session (e.g. a thief's).
    // EmailVerified = 1: the link came by email, which proves the member reads that inbox. A date of
    // birth still waiting from sign-up goes, and a yes to marketing emails if the address was never
    // confirmed: whoever signed up may not be this inbox's owner
    let (sql, notice) = if by_admin {
        // Also turns 2FA off: an admin reset link is the way back in after losing the phone
        (
            "UPDATE dbo.Users SET PasswordHash = @P1, EmailVerified = 1, PendingBirthDate = NULL, MarketingOptInAt = IIF(EmailVerified = 1, MarketingOptInAt, NULL), TotpEnabled = 0, TotpSecret = NULL, TotpFailures = 0, SessionVersion = SessionVersion + 1 WHERE Id = @P2",
            t("mail.resetByAdmin"),
        )
    } else {
        (
            "UPDATE dbo.Users SET PasswordHash = @P1, EmailVerified = 1, PendingBirthDate = NULL, MarketingOptInAt = IIF(EmailVerified = 1, MarketingOptInAt, NULL), SessionVersion = SessionVersion + 1 WHERE Id = @P2",
            t("mail.passwordReset"),
        )
    };
    db.execute(sql, &[&hash, &id]).await.map_err(internal)?;
    send_security_notice(&state, email, notice);
    Ok(StatusCode::OK)
}

pub async fn verify_email(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    Json(r): Json<TokenRequest>,
) -> ApiResult<StatusCode> {
    let invalid = || bad_request(t("account.badVerifyLink"));
    let (id, _) = read_token(&r.token, &verify_key(&state.jwt_secret)).ok_or_else(invalid)?;
    // One transaction: confirming takes the date of birth given at sign-up off the account and puts
    // it on the profile, or does neither, so a failed try can be tried again. The date is taken only
    // once: a second click finds none, and can't bring back one deleted since. Only on the first
    // confirmation: an account already confirmed some other way (a reset by an older API, which left
    // the date behind) never takes it. An error drops the connection, which rolls it back
    batch(&mut db, "BEGIN TRANSACTION").await?;
    let pending: Option<chrono::NaiveDate> = one_row(
        &mut db,
        "UPDATE dbo.Users SET EmailVerified = 1, PendingBirthDate = NULL
         OUTPUT IIF(DELETED.EmailVerified = 0, DELETED.PendingBirthDate, NULL) WHERE Id = @P1",
        &[&id],
    )
    .await?
    // No such account: it was never confirmed in 30 days (dbo.ExpireSignUps)
    .ok_or_else(invalid)?
    .get(0);
    if let Some(birth_date) = pending {
        // Profiles only takes the connection's own member's rows (security.sql). An unconfirmed
        // account can't sign in, so it has no profile yet; NOT EXISTS is only a guard
        set_user(&mut db, id).await.map_err(internal)?;
        db.execute(
            "INSERT INTO dbo.Profiles (UserId, BirthDate) SELECT @P1, @P2
             WHERE NOT EXISTS (SELECT 1 FROM dbo.Profiles WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @P1)",
            &[&id, &birth_date],
        )
        .await
        .map_err(internal)?;
    }
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::OK)
}

pub async fn reactivate_account(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(c): Json<Credentials>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    // Like login: it checks the password too, so a bot stopped at login would guess here instead
    check_captcha(&state, c.captcha.as_deref(), ip).await?;
    let account = verify_credentials(&mut db, &c, ip).await?;
    // Bump SessionVersion so tokens from before the deactivation don't come back to life.
    // Active = 0 means an already-active account isn't touched, so this can't sign anyone out.
    db.execute(
        "UPDATE dbo.Users SET Active = 1, SessionVersion = SessionVersion + 1 WHERE Id = @P1 AND Active = 0",
        &[&account.id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::OK)
}

// ?photo=false leaves the photo out (avatar null): the app asks again each hour as the token
// renews, and keeps the photo it has rather than download up to 256 KB of it each time
pub async fn get_profile(
    AuthUser(user_id, mut db): AuthUser,
    Query(q): Query<ProfileQuery>,
) -> ApiResult<Json<Profile>> {
    let photo = q.photo.unwrap_or(true);
    let row = one_row(
        &mut db,
        "SELECT u.FirstName, u.LastName, u.Email, u.IsAdmin, u.IsCoach, u.Language, u.MembershipStatus,
                u.MembershipEndsAt, IIF(@P2 = 1, u.Avatar, NULL) AS Avatar, u.PrivacyAccepted, u.AgeChecked,
                CAST(IIF(u.MarketingOptInAt IS NULL, 0, 1) AS BIT) AS Marketing,
                CAST(IIF(u.PasswordHash IS NULL, 0, 1) AS BIT) AS HasPassword,
                (SELECT STRING_AGG(Provider, ',') FROM dbo.UserLogins WHERE UserId = @P1) AS Logins,
                (SELECT COUNT(*) FROM dbo.Coaching WHERE ClientId = @P1 AND Status = 'active') AS HasPt,
                (SELECT COUNT(*) FROM dbo.Coaching c WHERE c.ClientId = @P1 AND c.Status = 'ended'
                 AND EXISTS (SELECT 1 FROM dbo.Messages m WHERE m.LinkId = c.Id)) AS PastPt,
                -- Only from someone who is still a PT, as GET /me/coach lists them
                (SELECT COUNT(*) FROM dbo.Coaching c
                 JOIN dbo.Users pt ON pt.Id = c.CoachId AND pt.IsCoach = 1 AND pt.Active = 1
                 WHERE c.Email = u.Email AND c.Status = 'invited') AS PtInvites,
                -- What's new: the live one, unless they closed it or joined after it went up
                IIF(a.Id > ISNULL(u.SeenAnnouncement, 0) AND a.PostedAt > u.CreatedAt, a.Id, NULL)
                    AS AnnouncementId,
                a.Title AS AnnouncementTitle, a.Body AS AnnouncementBody
         FROM dbo.Users u
         OUTER APPLY (SELECT TOP 1 Id, Title, Body, PostedAt FROM dbo.Announcements
                      WHERE EndedAt IS NULL ORDER BY Id DESC) a
         WHERE u.Id = @P1",
        &[&user_id, &photo],
    )
    .await?
    .ok_or_else(|| internal("user missing"))?;
    let age_checked = col(&row, "AgeChecked")? || age_known(&mut db, user_id).await?;
    Ok(Json(Profile {
        first_name: row.get::<&str, _>("FirstName").map(str::to_string),
        last_name: row.get::<&str, _>("LastName").map(str::to_string),
        email: col::<&str>(&row, "Email")?.to_string(),
        plus: has_plus(&row),
        membership_status: row.get::<&str, _>("MembershipStatus").map(str::to_string),
        membership_ends_at: row
            .get::<chrono::NaiveDateTime, _>("MembershipEndsAt")
            .map(|t| t.and_utc()),
        avatar: row.get::<&str, _>("Avatar").map(str::to_string),
        has_password: col(&row, "HasPassword")?,
        logins: row
            .get::<&str, _>("Logins")
            .map_or_else(Vec::new, |s| s.split(',').map(String::from).collect()),
        privacy_accepted: row.get("PrivacyAccepted"),
        age_checked,
        marketing: col(&row, "Marketing")?,
        language: row.get::<&str, _>("Language").map(str::to_string),
        is_coach: col(&row, "IsCoach")?,
        has_pt: col::<i32>(&row, "HasPt")? > 0,
        pt_invites: col(&row, "PtInvites")?,
        past_pt: col::<i32>(&row, "PastPt")? > 0,
        announcement: match row.get::<i32, _>("AnnouncementId") {
            Some(id) => Some(Notice {
                id,
                title: col::<&str>(&row, "AnnouncementTitle")?.to_string(),
                body: col::<&str>(&row, "AnnouncementBody")?.to_string(),
                posted_at: None,
            }),
            None => None,
        },
    }))
}

// Whether a member not marked yet has a date of birth on their profile (from sign-up, or the calorie
// form) that makes them old enough, and marks them
async fn age_known(db: &mut Db, user_id: i32) -> ApiResult<bool> {
    let born = one_row(
        db,
        "SELECT BirthDate FROM dbo.Profiles WHERE UserId = @P1 AND BirthDate IS NOT NULL",
        &[&user_id],
    )
    .await?;
    let Some(born) = born else {
        return Ok(false);
    };
    if check_age(col(&born, "BirthDate")?).is_err() {
        return Ok(false);
    }
    db.execute(
        "UPDATE dbo.Users SET AgeChecked = 1 WHERE Id = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    Ok(true)
}

// Asked once of a member who joined without giving one (Apple, Google, or before sign-up asked), and
// put on their profile for the calorie target. Under 16 it's refused, as at sign-up
pub async fn put_birth_date(
    AuthUser(user_id, mut db): AuthUser,
    Json(b): Json<BirthDateAnswer>,
) -> ApiResult<StatusCode> {
    check_age(b.birth_date).map_err(bad_request)?;
    // An early return closes the connection, which undoes the transaction
    batch(&mut db, "BEGIN TRANSACTION").await?;
    db.execute(
        "UPDATE dbo.Profiles WITH (UPDLOCK, HOLDLOCK) SET BirthDate = @P2 WHERE UserId = @P1;
         IF @@ROWCOUNT = 0 INSERT INTO dbo.Profiles (UserId, BirthDate) VALUES (@P1, @P2);
         UPDATE dbo.Users SET AgeChecked = 1 WHERE Id = @P1",
        &[&user_id, &b.birth_date],
    )
    .await
    .map_err(internal)?;
    batch(&mut db, "COMMIT").await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn put_name(
    AuthUser(user_id, mut db): AuthUser,
    Json(n): Json<NameChange>,
) -> ApiResult<StatusCode> {
    let (first_name, last_name) = (n.first_name.trim(), n.last_name.trim());
    check_names(first_name, last_name)?;
    db.execute(
        "UPDATE dbo.Users SET FirstName = @P1, LastName = @P2 WHERE Id = @P3",
        &[&first_name, &last_name, &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::OK)
}

// Kept on the account, so the member's other devices, reminders and emails follow it
pub async fn put_language(
    AuthUser(user_id, mut db): AuthUser,
    Json(l): Json<LanguageChoice>,
) -> ApiResult<StatusCode> {
    if Language::from_code(&l.language).is_none() {
        return Err(bad_request(t("account.badLanguage")));
    }
    db.execute(
        "UPDATE dbo.Users SET Language = @P1 WHERE Id = @P2",
        &[&l.language, &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

const EMAIL_TAKEN: &str = "account.emailTaken";

// Mails a link to the new address, and the email changes only when it's opened: proof they read that
// inbox. Unlike sign-up it says when the address is taken, but only after the password, and only to a
// few tries (new-email below), so it's no fast way to find out who's a member
pub async fn change_email(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<EmailChangeRequest>,
) -> ApiResult<StatusCode> {
    let to = r.email.trim().to_lowercase();
    if !valid_email(&to) || !fits(&to, 256) {
        return Err(bad_request(t("account.badEmail")));
    }
    let ip = client_ip(peer.ip(), &headers);
    let row = confirm_member(&state, &mut db, user_id, ip, r.confirmation).await?;
    let from = col::<&str>(&row, "Email")?;
    if to == from {
        return Err(bad_request(t("account.sameEmail")));
    }
    // Before the check for a taken address, which answers without spending may_mail:
    // 5 tries a member, then one more every 20 minutes
    if !allow(&mut db, &format!("new-email:{user_id}"), 20 * 60, 5).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            t("account.triesTwenty").into(),
        ));
    }
    let taken = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Users WHERE Email = @P1",
        &[&to],
    )
    .await?;
    if taken > 0 {
        return Err((StatusCode::CONFLICT, t(EMAIL_TAKEN).into()));
    }
    if !may_mail(&mut db, "email", &to, ip).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            t("account.linksTwenty").into(),
        ));
    }
    let token = make_email_token(
        user_id,
        col(&row, "SessionVersion")?,
        from,
        &to,
        &state.jwt_secret,
    )
    .map_err(internal)?;
    send_mail(
        state.clone(),
        to,
        t("mail.newEmailSubject"),
        fill(
            "mail.newEmail",
            &[("link", &format!("{}/#email={token}", state.frontend_url))],
        ),
    );
    Ok(StatusCode::OK)
}

// The link change_email mailed. It bumps SessionVersion, which the link must match: so it works once
// (even if the email later changes back), not after a log out or password change, and the member
// logs in again with the new address. Active = 1: not for a deactivated account
pub async fn confirm_email(
    State(state): State<Arc<AppState>>,
    Conn(mut db): Conn,
    Json(r): Json<TokenRequest>,
) -> ApiResult<StatusCode> {
    let invalid = || bad_request(t("account.badLink"));
    let change = read_email_token(&r.token, &state.jwt_secret).ok_or_else(invalid)?;
    let changed = match db
        .execute(
            "UPDATE dbo.Users SET Email = @P1, EmailVerified = 1, SessionVersion = SessionVersion + 1
             WHERE Id = @P2 AND Email = @P3 AND SessionVersion = @P4 AND Active = 1",
            &[&change.to.as_str(), &change.sub, &change.from.as_str(), &change.ver],
        )
        .await
    {
        Ok(done) => done.total(),
        // 2627 / 2601: someone signed up with it after the link was sent
        Err(tiberius::error::Error::Server(e)) if e.code() == 2627 || e.code() == 2601 => {
            return Err((StatusCode::CONFLICT, t(EMAIL_TAKEN).into()));
        }
        Err(e) => return Err(internal(e)),
    };
    if changed == 0 {
        return Err(invalid());
    }
    send_security_notice(
        &state,
        &change.from,
        &fill("mail.emailChanged", &[("email", &change.to)]),
    );
    // Stripe mails receipts and failed-payment notices to the address it got at checkout. The email
    // has changed either way, so a failure here is only logged (internal() does that)
    let customer = one_row(
        &mut db,
        "SELECT StripeCustomerId FROM dbo.Users WHERE Id = @P1",
        &[&change.sub],
    )
    .await
    .ok()
    .flatten()
    .and_then(|r| r.get::<&str, _>(0).map(String::from));
    if let Some(id) = customer {
        let email = [("email", change.to.as_str())];
        let _ = crate::stripe::post(&state, &format!("customers/{id}"), &email, None).await;
    }
    Ok(StatusCode::OK)
}

pub async fn accept_privacy(
    AuthUser(user_id, mut db): AuthUser,
    Json(body): Json<PrivacyAcceptance>,
) -> ApiResult<StatusCode> {
    if !sane(body.version) {
        return Err(bad_request(t("nutrition.badDate")));
    }
    save_privacy(&mut db, user_id, body.version).await?;
    Ok(StatusCode::OK)
}

// Which policy they accepted, and when: the record to show if anyone asks
async fn save_privacy(db: &mut Db, user_id: i32, version: chrono::NaiveDate) -> ApiResult<()> {
    db.execute(
        "UPDATE dbo.Users SET PrivacyAccepted = @P2, PrivacyAcceptedAt = SYSUTCDATETIME()
         WHERE Id = @P1",
        &[&user_id, &version],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

// The page sends a 256 px JPEG of about 20 to 60 KB; 256 KB of base64 leaves plenty of room
const MAX_AVATAR_CHARS: usize = 256 * 1024;

// A profile picture must be base64 of a JPEG. Only JPEG: every JPEG starts FF D8 FF, which is "/9j/" in
// base64, and the page always shows it as image/jpeg, so nothing else can be smuggled in
pub fn check_avatar(image: &str) -> ApiResult<()> {
    if image.len() > MAX_AVATAR_CHARS {
        return Err((
            StatusCode::PAYLOAD_TOO_LARGE,
            t("account.pictureTooBig").into(),
        ));
    }
    let jpeg = image.starts_with("/9j/")
        && image
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='));
    if !jpeg {
        return Err(bad_request(t("account.pictureBad")));
    }
    Ok(())
}

pub async fn put_avatar(
    AuthUser(user_id, mut db): AuthUser,
    Json(a): Json<NewAvatar>,
) -> ApiResult<StatusCode> {
    check_avatar(&a.image)?;
    db.execute(
        "UPDATE dbo.Users SET Avatar = @P1 WHERE Id = @P2",
        &[&a.image.as_str(), &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::OK)
}

pub async fn delete_avatar(AuthUser(user_id, mut db): AuthUser) -> ApiResult<StatusCode> {
    db.execute(
        "UPDATE dbo.Users SET Avatar = NULL WHERE Id = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::OK)
}

// A member writing to support from Account > Help: emailed to SUPPORT_MAIL_TO, answered by replying
pub async fn send_support(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
    headers: HeaderMap,
    Json(m): Json<SupportMessage>,
) -> ApiResult<StatusCode> {
    let message = m.message.trim();
    if message.is_empty() || !fits(message, 2000) {
        return Err(bad_request(t("account.supportLength")));
    }
    if !plain(message, true) {
        return Err(bad_request(t("shared.hiddenInMessage")));
    }
    may_write_in(&mut db, "support", user_id).await?;
    let row = member_row(&mut db, user_id).await?;
    let email = col::<&str>(&row, "Email")?;
    let name = [row.get::<&str, _>("FirstName"), row.get("LastName")]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" ");
    let ua: String = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .chars()
        .take(200)
        .collect();
    let body = fill(
        "owner.support",
        &[
            ("name", &name),
            ("email", &email),
            ("id", &user_id),
            ("message", &message),
            ("ua", &ua),
        ],
    );
    // Their name in the subject, so Gmail doesn't thread different members' messages together
    let subject = fill(
        "owner.supportSubject",
        &[("name", if name.is_empty() { &email } else { &name })],
    );
    // Waited for, unlike other mail: if it doesn't go, the member is told and the app keeps their message
    send_mail_reply_to(
        &state,
        &state.support_mail_to,
        email.parse().ok(),
        subject,
        body,
    )
    .await
    .map_err(|e| internal(format!("mail error: {e}")))?;
    Ok(StatusCode::NO_CONTENT)
}

// The checks before deactivating or deleting, once confirm_member has checked it's them (`row` is
// what it returned): no live Plus (`status`, from current_status), since neither stops Stripe billing
// and afterwards the member can't reach Manage membership to cancel it
async fn check_can_leave(
    db: &mut Db,
    user_id: i32,
    row: &Row,
    status: Option<&str>,
    verb: &str,
) -> ApiResult<()> {
    if !can_join(status) {
        return Err((
            StatusCode::CONFLICT,
            fill("account.cancelFirst", &[("verb", &verb)]),
        ));
    }
    // set_role keeps one admin by refusing to remove your own access; leaving mustn't get round that
    if row.get::<bool, _>("IsAdmin") == Some(true)
        && count_rows(
            db,
            "SELECT COUNT(*) FROM dbo.Users WHERE IsAdmin = 1 AND Active = 1 AND Id <> @P1",
            &[&user_id],
        )
        .await?
            == 0
    {
        return Err((
            StatusCode::CONFLICT,
            fill("account.onlyAdmin", &[("verb", &verb)]),
        ));
    }
    Ok(())
}

pub async fn delete_account(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<Confirmation>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    let row = confirm_member(&state, &mut db, user_id, ip, r).await?;
    let status = current_status(&state, &mut db, user_id).await?;
    check_can_leave(
        &mut db,
        user_id,
        &row,
        status.as_deref(),
        t("account.deactivate"),
    )
    .await?;
    db.execute(
        "UPDATE dbo.Users SET Active = 0 WHERE Id = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    // Dated, for the red count on the Admin screen's Active tile
    record(&mut db, user_id, "deactivated").await?;
    Ok(StatusCode::OK)
}

// Deletes the account and everything in it for good. The App Store asks for this: deactivating
// alone isn't enough (guideline 5.1.1(v))
pub async fn erase_account(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<Confirmation>,
) -> ApiResult<StatusCode> {
    let ip = client_ip(peer.ip(), &headers);
    let row = confirm_member(&state, &mut db, user_id, ip, r).await?;
    let status = current_status(&state, &mut db, user_id).await?;
    check_can_leave(
        &mut db,
        user_id,
        &row,
        status.as_deref(),
        t("account.delete"),
    )
    .await?;
    // Read before the delete takes them; Apple is told after, so a failed delete changes nothing there
    let apple = all_rows(
        &mut db,
        "SELECT AppleClientId, AppleRefreshToken FROM dbo.UserLogins
         WHERE UserId = @P1 AND AppleRefreshToken IS NOT NULL",
        &[&user_id],
    )
    .await?;
    // DeleteMember deletes whoever the connection is tagged with, so it can only ever be this member
    db.execute("EXEC dbo.DeleteMember", &[])
        .await
        .map_err(internal)?;
    // Not col(): the account is gone, so nothing past this point may answer with an error
    for login in &apple {
        if let (Some(client_id), Some(sealed)) =
            (login.get("AppleClientId"), login.get("AppleRefreshToken"))
        {
            match open_secret(&state.totp_key, user_id, sealed) {
                Ok(token) => {
                    revoke_apple(&state, client_id, &String::from_utf8_lossy(&token)).await;
                }
                Err(e) => eprintln!("apple revoke skipped: {e}"),
            }
        }
    }
    Ok(StatusCode::OK)
}

// 400 for a wrong current password, not 401: the frontend reads 401 as "session expired"
fn wrong_password() -> (StatusCode, String) {
    bad_request(t("account.wrongPassword"))
}

// The stored hash, which reset links are keyed to. "" for a member who joined with Apple or Google
// and has no password: their reset link sets the first one, and stops working once it has
pub fn password_hash(row: &Row) -> &str {
    row.get("PasswordHash").unwrap_or("")
}

// The signed-in member's row, with the columns the security changes read
pub async fn member_row(db: &mut Db, user_id: i32) -> ApiResult<Row> {
    one_row(
        db,
        "SELECT PasswordHash, Email, FirstName, LastName, IsAdmin, TotpEnabled, TotpSecret, MembershipStatus,
                SessionVersion
         FROM dbo.Users WHERE Id = @P1",
        &[&user_id],
    )
    .await?
    .ok_or_else(|| internal("user missing"))
}

// Checks the signed-in member's current password before a security change, within the same tries as
// logging in: someone with a stolen session mustn't get more guesses at it. Returns their row
// (member_row), so callers don't query the user twice
pub async fn require_password(
    db: &mut Db,
    user_id: i32,
    ip: IpAddr,
    password: String,
) -> ApiResult<Row> {
    if !may_try_password(db, user_id, ip).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            t("shared.triesMinute").into(),
        ));
    }
    let row = member_row(db, user_id).await?;
    let Some(stored) = row.get::<&str, _>("PasswordHash") else {
        return Err(bad_request(t("account.noPassword")));
    };
    if !password_matches(password, stored.to_string()).await? {
        return Err(wrong_password());
    }
    Ok(row)
}

// The member's own email and names, which a new password must not be built from
fn own_words(row: &Row) -> Vec<&str> {
    ["Email", "FirstName", "LastName"]
        .iter()
        .filter_map(|c| row.get::<&str, _>(*c))
        .collect()
}

pub async fn change_password(
    State(state): State<Arc<AppState>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AuthUser(user_id, mut db): AuthUser,
    Json(r): Json<PasswordChange>,
) -> ApiResult<Response> {
    let ip = client_ip(peer.ip(), &headers);
    let row = require_password(&mut db, user_id, ip, r.current).await?;
    check_password(&r.new, &own_words(&row)).map_err(bad_request)?;
    let hash = hash_password(r.new).await?;
    // Signs out every other device; this one gets a new token below
    let new_version: i32 = one_row(
        &mut db,
        "UPDATE dbo.Users SET PasswordHash = @P1, SessionVersion = SessionVersion + 1 OUTPUT INSERTED.SessionVersion WHERE Id = @P2",
        &[&hash, &user_id],
    )
    .await?
    .and_then(|r| r.get(0))
    .ok_or_else(|| internal("update returned no version"))?;
    if let Some(email) = row.get::<&str, _>("Email") {
        send_security_notice(&state, email, t("mail.passwordChanged"));
    }
    let token = make_token(user_id, new_version, &state.jwt_secret).map_err(internal)?;
    let resp = Json(LoginResponse {
        access_token: Some(token),
        is_admin: row.get("IsAdmin").unwrap_or(false),
        two_factor: row.get("TotpEnabled").unwrap_or(false),
        ..Default::default()
    });
    // The version bump also kills this device's "Stay logged in" cookie, so replace it if there was one
    with_refresh_cookie(
        resp,
        cookie(&headers, "refresh").is_some(),
        user_id,
        new_version,
        &state.jwt_secret,
    )
}

// Swaps the "Stay logged in" cookie for a fresh access token: when the app opens, when the hour-long
// token runs out, and before a log out that waited for signal
pub async fn refresh(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    let expired = || (StatusCode::UNAUTHORIZED, t("app.notSignedIn").to_string());
    let token = cookie(&headers, "refresh").ok_or_else(expired)?;
    let (id, ver) = read_token(token, &refresh_key(&state.jwt_secret)).ok_or_else(expired)?;
    let mut db = connect(&state).await.map_err(no_database)?;
    let row = one_row(
        &mut db,
        "SELECT Active, IsAdmin, SessionVersion, TotpEnabled FROM dbo.Users WHERE Id = @P1",
        &[&id],
    )
    .await?
    .ok_or_else(expired)?;
    // Same checks as authenticate(): deactivated, or signed out since the cookie was made
    if !session_valid(&row, ver) {
        return Ok(([(SET_COOKIE, CLEAR_REFRESH)], expired()).into_response());
    }
    let access = make_token(id, ver, &state.jwt_secret).map_err(internal)?;
    Ok(Json(LoginResponse {
        access_token: Some(access),
        is_admin: row.get("IsAdmin").unwrap_or(false),
        two_factor: row.get("TotpEnabled").unwrap_or(false),
        ..Default::default()
    })
    .into_response())
}

// Signs this user out everywhere: every token they hold stops working
pub async fn logout(AuthUser(user_id, mut db): AuthUser) -> ApiResult<impl IntoResponse> {
    db.execute(
        "UPDATE dbo.Users SET SessionVersion = SessionVersion + 1 WHERE Id = @P1",
        &[&user_id],
    )
    .await
    .map_err(internal)?;
    // The version bump already kills the cookie; this also deletes it from the browser
    Ok(([(SET_COOKIE, CLEAR_REFRESH)], StatusCode::OK))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_members_own_reset_link_never_counts_as_an_admins() {
        use crate::tokens::make_reset_token;
        let own = make_self_reset_token(7, "secret", "a@b.com", "hash").unwrap();
        let admin = make_reset_token(7, "secret", "a@b.com", "hash").unwrap();
        // Some(false) is what still asks for the 2FA code
        assert_eq!(reset_kind(&own, "secret", "a@b.com", "hash"), Some(false));
        assert_eq!(reset_kind(&admin, "secret", "a@b.com", "hash"), Some(true));
        assert_eq!(
            reset_kind(&own, "secret", "a@b.com", "new-hash"),
            None,
            "dies once the password changes"
        );
        assert_eq!(
            reset_kind(&admin, "secret", "new@b.com", "hash"),
            None,
            "and once the email changes: the old inbox's link is no use"
        );
        assert_eq!(
            reset_kind(&own, "other-secret", "a@b.com", "hash"),
            None,
            "forged"
        );
    }

    // A member who joined with Apple or Google has no password hash; their login token must not
    // pass as a reset link, which would set a password and turn 2FA off without a code
    #[test]
    fn a_login_token_is_never_a_reset_link() {
        for hash in ["", "hash"] {
            let login = make_token(7, 0, "secret").unwrap();
            assert_eq!(
                reset_kind(&login, "secret", "", hash),
                None,
                "hash {hash:?}"
            );
            // and the other way: an admin's reset link is no login token
            let admin = crate::tokens::make_reset_token(7, "secret", "", hash).unwrap();
            assert_eq!(read_token(&admin, b"secret"), None, "hash {hash:?}");
        }
    }

    // Needs SQL Server, as CI's api-db job has. Run after schema.sql and security.sql:
    // cargo test -- --ignored. It all happens in one transaction that's rolled back (or dropped with the
    // connection if the test fails), so the database is left as it was, its real admins included
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn the_only_admin_cant_leave() {
        async fn add_admin(db: &mut Db, email: &str, hash: &str) -> i32 {
            one_row(
                db,
                "INSERT INTO dbo.Users (FirstName, LastName, Email, PasswordHash, IsAdmin)
                 OUTPUT INSERTED.Id VALUES (N'Test', N'Admin', @P1, @P2, 1)",
                &[&email, &hash],
            )
            .await
            .unwrap()
            .and_then(|r| r.get(0))
            .unwrap()
        }
        let mut db = crate::state::test_db().await;
        crate::state::batch(&mut db, "BEGIN TRANSACTION")
            .await
            .unwrap();
        // Nobody else is an admin, inside this transaction only
        db.execute("UPDATE dbo.Users SET IsAdmin = 0", &[])
            .await
            .unwrap();
        let password = "only-Admin-test-9!";
        let hash = hash_password(password.into()).await.unwrap();
        let pid = std::process::id();
        let id = add_admin(&mut db, &format!("only-admin-{pid}@test.invalid"), &hash).await;
        let ip = std::net::Ipv4Addr::LOCALHOST.into();
        let row = require_password(&mut db, id, ip, password.into())
            .await
            .unwrap();
        let err = check_can_leave(&mut db, id, &row, None, "delete")
            .await
            .unwrap_err();
        assert_eq!(err.0, StatusCode::CONFLICT, "{}", err.1);
        let second = add_admin(&mut db, &format!("second-admin-{pid}@test.invalid"), &hash).await;
        let set_active = "UPDATE dbo.Users SET Active = @P1 WHERE Id = @P2";
        db.execute(set_active, &[&false, &second]).await.unwrap();
        assert!(
            check_can_leave(&mut db, id, &row, None, "delete")
                .await
                .is_err(),
            "a deactivated admin can't run the app"
        );
        db.execute(set_active, &[&true, &second]).await.unwrap();
        assert!(
            check_can_leave(&mut db, id, &row, None, "delete")
                .await
                .is_ok(),
            "with another admin they may go"
        );
        crate::state::batch(&mut db, "ROLLBACK").await.unwrap();
    }

    // As gym_app in CI: the columns are there (schema.sql) and it may write them
    #[tokio::test]
    #[ignore = "needs SQL Server"]
    async fn an_accepted_privacy_policy_is_saved_with_its_date() {
        let mut db = crate::state::test_db().await;
        crate::state::batch(&mut db, "BEGIN TRANSACTION")
            .await
            .unwrap();
        let email = format!("privacy-{}@test.invalid", std::process::id());
        let id: i32 = one_row(
            &mut db,
            "INSERT INTO dbo.Users (Email, PasswordHash) OUTPUT INSERTED.Id VALUES (@P1, N'x')",
            &[&email],
        )
        .await
        .unwrap()
        .and_then(|r| r.get(0))
        .unwrap();
        let version = chrono::NaiveDate::from_ymd_opt(2026, 12, 9).unwrap();
        save_privacy(&mut db, id, version).await.unwrap();
        let row = one_row(
            &mut db,
            "SELECT PrivacyAccepted, PrivacyAcceptedAt FROM dbo.Users WHERE Id = @P1",
            &[&id],
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(
            row.get::<chrono::NaiveDate, _>("PrivacyAccepted"),
            Some(version)
        );
        assert!(
            row.get::<chrono::NaiveDateTime, _>("PrivacyAcceptedAt")
                .is_some()
        );
        crate::state::batch(&mut db, "ROLLBACK").await.unwrap();
    }

    #[test]
    fn only_people_aged_16_and_over_may_sign_up() {
        let today = chrono::Utc::now().date_naive();
        let years_ago = |y: u32| today - chrono::Months::new(y * 12);
        assert!(check_age(years_ago(16)).is_ok(), "16 today");
        assert!(check_age(years_ago(40)).is_ok());
        assert!(
            check_age(years_ago(16) + chrono::Duration::days(2)).is_err(),
            "16 in two days"
        );
        assert!(check_age(years_ago(10)).is_err());
        assert!(
            check_age(today + chrono::Duration::days(30)).is_err(),
            "not born yet"
        );
        assert!(check_age(chrono::NaiveDate::from_ymd_opt(1850, 1, 1).unwrap()).is_err());
    }

    #[test]
    fn only_a_small_jpeg_is_stored() {
        assert!(check_avatar("/9j/4AAQSkZJRg==").is_ok());
        assert!(check_avatar("iVBORw0KGgo=").is_err(), "a PNG");
        assert!(check_avatar("/9j/<script>").is_err(), "not base64");
        assert!(
            check_avatar(&format!("/9j/{}", "A".repeat(MAX_AVATAR_CHARS))).is_err(),
            "too big"
        );
    }

    // A table that points at a member and isn't in DeleteMember makes deleting an account fail
    // with a foreign-key error. A plain `cargo test` has no database, so this reads schema.sql as text: every
    // CREATE TABLE, and every ALTER TABLE that adds a column pointing at a member
    #[test]
    fn delete_member_clears_every_table_that_points_at_a_member() {
        let schema = include_str!("../sql/schema.sql");
        let (_, procedure) = schema
            .split_once("CREATE OR ALTER PROCEDURE dbo.DeleteMember")
            .expect("schema.sql makes dbo.DeleteMember");
        let mut checked = 0;
        for (keyword, end) in [("CREATE TABLE ", ");"), ("ALTER TABLE ", ";")] {
            for block in schema.split(keyword).skip(1) {
                let (table, rest) = block.split_once(' ').expect("a table's name");
                // The statement ends at the first `end`
                if rest
                    .split(end)
                    .next()
                    .unwrap_or(rest)
                    .contains("REFERENCES dbo.Users")
                {
                    assert!(
                        procedure.contains(&format!("DELETE FROM {table} ")),
                        "DeleteMember doesn't delete from {table}"
                    );
                    checked += 1;
                }
            }
        }
        // As many as there are today: proves the parsing found them
        assert!(checked >= 16, "found only {checked} tables");
    }
}
