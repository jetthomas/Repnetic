// Phone notifications, for new messages (KAN-28) and reminders (reminders.rs): web push, for the website and the home-screen app.
// A browser that said yes gives an address at its maker's push service (Apple, Google, Mozilla or
// Microsoft) and a key; a notification is sealed with that key and posted there, so the service passes
// it on without being able to read it
use std::{sync::Arc, time::Duration};

use axum::{Json, extract::State, http::StatusCode};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use jiff::Timestamp;
use p256::{
    PublicKey, SecretKey,
    ecdsa::{Signature, SigningKey, signature::Signer},
    elliptic_curve::sec1::ToSec1Point,
};
use reqwest::{Url, header};
use ring::{
    aead, hmac,
    rand::{SecureRandom, SystemRandom},
};
use serde_json::json;
use tokio::sync::Semaphore;

use crate::coaching::duplicate;
use crate::extractors::AuthUser;
use crate::messages::unread_of;
use crate::models::{PushDevice, PushGone, PushKey};
use crate::state::{
    ApiResult, AppState, Db, all_rows, bad_request, col, connect, count_rows, internal, one_row,
};
use crate::text::{Language, fill, speaking, t};

// The API's own key, which every push service checks its notifications against. Made from JWT_SECRET,
// so there's nothing more to set up; if that changes, each phone signs up again as it opens the app
fn api_key(jwt_secret: &str) -> ApiResult<SecretKey> {
    let secret = hmac::Key::new(hmac::HMAC_SHA256, jwt_secret.as_bytes());
    SecretKey::from_slice(hmac::sign(&secret, b"web push key").as_ref()).map_err(internal)
}

// A public key as 65 bytes, the form browsers and push services use
fn point(key: &PublicKey) -> Vec<u8> {
    key.to_sec1_point(false).as_bytes().to_vec()
}

pub async fn push_key(
    State(state): State<Arc<AppState>>,
    AuthUser(..): AuthUser,
) -> ApiResult<Json<PushKey>> {
    let key = api_key(&state.jwt_secret)?.public_key();
    Ok(Json(PushKey {
        key: URL_SAFE_NO_PAD.encode(point(&key)),
    }))
}

// Only the browser makers' push services. The API posts to this address, so any other one could aim
// it at a machine that only the API can reach
fn is_push_service(endpoint: &str) -> bool {
    let Ok(url) = Url::parse(endpoint) else {
        return false;
    };
    let host = url.host_str().unwrap_or_default();
    url.scheme() == "https"
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && (host == "fcm.googleapis.com"
            || [
                ".push.apple.com",
                ".push.services.mozilla.com",
                ".notify.windows.com",
            ]
            .iter()
            .any(|maker| host.ends_with(maker)))
}

// A browser's key and secret as it sends them, base64url
fn browser_keys(p256dh: &str, auth: &str) -> Option<(PublicKey, Vec<u8>)> {
    let key = PublicKey::from_sec1_bytes(&URL_SAFE_NO_PAD.decode(p256dh).ok()?).ok()?;
    let auth = URL_SAFE_NO_PAD.decode(auth).ok()?;
    (auth.len() == 16).then_some((key, auth))
}

// This browser gets the member's notifications from now on, and nobody else's. Asked again each time
// the app opens, as a browser may change its address
pub async fn add_push(
    AuthUser(user_id, mut db): AuthUser,
    Json(d): Json<PushDevice>,
) -> ApiResult<StatusCode> {
    if d.endpoint.len() > 1000
        || !d.endpoint.is_ascii()
        || !is_push_service(&d.endpoint)
        || d.keys.p256dh.len() > 100
        || browser_keys(&d.keys.p256dh, &d.keys.auth).is_none()
    {
        return Err(bad_request(t("push.badBrowser")));
    }
    // SessionVersion: logging out, or a new password, bumps the member's, and their notifications stop
    // until this is asked again. Those left behind go here, and so do all but the 9 newest others
    let saved = db
        .execute(
            "DELETE FROM dbo.PushDevices WHERE Endpoint = @P2;
             DELETE FROM dbo.PushDevices WHERE UserId = @P1
               AND (SessionVersion <> (SELECT SessionVersion FROM dbo.Users WHERE Id = @P1)
                 OR Id NOT IN (SELECT TOP 9 Id FROM dbo.PushDevices WHERE UserId = @P1 ORDER BY Id DESC));
             INSERT INTO dbo.PushDevices (UserId, SessionVersion, Endpoint, P256dh, Auth, Messages)
             SELECT Id, SessionVersion, @P2, @P3, @P4, @P5 FROM dbo.Users WHERE Id = @P1;",
            &[
                &user_id,
                &d.endpoint,
                &d.keys.p256dh,
                &d.keys.auth,
                &d.messages,
            ],
        )
        .await;
    match saved {
        // UX_PushDevices_Endpoint: two tabs asked at once, and the other one saved it
        Err(e) if !duplicate(&e) => Err(internal(e)),
        _ => Ok(StatusCode::NO_CONTENT),
    }
}

// Turned off in Account. Already gone is fine too
pub async fn remove_push(
    AuthUser(user_id, mut db): AuthUser,
    Json(d): Json<PushGone>,
) -> ApiResult<StatusCode> {
    db.execute(
        "DELETE FROM dbo.PushDevices WHERE UserId = @P1 AND Endpoint = @P2",
        &[&user_id, &d.endpoint],
    )
    .await
    .map_err(internal)?;
    Ok(StatusCode::NO_CONTENT)
}

// HKDF (RFC 5869) with SHA-256, for the 32 bytes or fewer that one round gives
fn hkdf(salt: &[u8], secret: &[u8], info: &[&[u8]]) -> hmac::Tag {
    let extracted = hmac::sign(&hmac::Key::new(hmac::HMAC_SHA256, salt), secret);
    let expand = hmac::Key::new(hmac::HMAC_SHA256, extracted.as_ref());
    hmac::sign(&expand, &[&info.concat()[..], &[1]].concat())
}

// `text` sealed so only that browser can read it (RFC 8291). `once` and `salt` are new each time
fn seal(
    text: &[u8],
    browser: &PublicKey,
    auth: &[u8],
    once: &SecretKey,
    salt: &[u8; 16],
) -> Result<Vec<u8>, ring::error::Unspecified> {
    let (theirs, ours) = (point(browser), point(&once.public_key()));
    let shared = once.diffie_hellman(browser);
    let secret = hkdf(
        auth,
        shared.raw_secret_bytes(),
        &[b"WebPush: info\0", &theirs, &ours],
    );
    let key = hkdf(salt, secret.as_ref(), &[b"Content-Encoding: aes128gcm\0"]);
    let nonce = hkdf(salt, secret.as_ref(), &[b"Content-Encoding: nonce\0"]);
    let key = aead::UnboundKey::new(&aead::AES_128_GCM, &key.as_ref()[..16])?;
    let nonce = aead::Nonce::try_assume_unique_for_key(&nonce.as_ref()[..12])?;
    // 2 marks the last part, and there's only one
    let mut sealed = [text, &[2]].concat();
    aead::LessSafeKey::new(key).seal_in_place_append_tag(nonce, aead::Aad::empty(), &mut sealed)?;
    // Then what the browser needs to open it: the salt, the size of a part, and our key
    Ok([
        &salt[..],
        &4096u32.to_be_bytes(),
        &[ours.len() as u8],
        &ours,
        &sealed,
    ]
    .concat())
}

// Says who is sending (VAPID, RFC 8292): signed for this push service, good for 12 hours
fn signed(key: &SecretKey, to: &Url, about: &str) -> String {
    let claims = json!({
        "aud": to.origin().ascii_serialization(),
        "exp": Timestamp::now().as_second() + 12 * 60 * 60,
        "sub": about,
    });
    let part = |v: &serde_json::Value| URL_SAFE_NO_PAD.encode(v.to_string());
    let jwt = format!(
        "{}.{}",
        part(&json!({ "typ": "JWT", "alg": "ES256" })),
        part(&claims)
    );
    let signature: Signature = SigningKey::from(key).sign(jwt.as_bytes());
    format!(
        "vapid t={jwt}.{}, k={}",
        URL_SAFE_NO_PAD.encode(signature.to_bytes()),
        URL_SAFE_NO_PAD.encode(point(&key.public_key()))
    )
}

pub struct Device {
    id: i32,
    endpoint: String,
    p256dh: String,
    auth: String,
}

// How long a push service keeps a notification for a phone that's off, in seconds. A message is worth
// having a day later; a reminder isn't (send_due)
const MESSAGE_KEPT: u32 = 24 * 60 * 60;
pub const REMINDER_KEPT: u32 = 60 * 60;

// Posts one notification. False when that browser is gone for good: permission taken back, say
async fn post(
    state: &AppState,
    device: &Device,
    topic: &str,
    kept: u32,
    text: &[u8],
) -> ApiResult<bool> {
    let (browser, auth) =
        browser_keys(&device.p256dh, &device.auth).ok_or_else(|| internal("bad push keys"))?;
    let (mut once, mut salt) = ([0; 32], [0; 16]);
    let random = SystemRandom::new();
    random.fill(&mut once).map_err(internal)?;
    random.fill(&mut salt).map_err(internal)?;
    let once = SecretKey::from_slice(&once).map_err(internal)?;
    let body = seal(text, &browser, &auth, &once, &salt).map_err(internal)?;
    let to = Url::parse(&device.endpoint).map_err(internal)?;
    let key = api_key(&state.jwt_secret)?;
    let res = state
        .http
        .post(to.clone())
        .header(
            header::AUTHORIZATION,
            signed(&key, &to, &state.frontend_url),
        )
        .header(header::CONTENT_ENCODING, "aes128gcm")
        // For a phone that's off: only the topic's newest one
        .header("TTL", kept)
        .header("Topic", topic)
        .header("Urgency", "high")
        .body(body)
        .send()
        .await
        .map_err(|e| internal(format!("push: {}", e.without_url())))?;
    let status = res.status();
    if status == StatusCode::NOT_FOUND || status == StatusCode::GONE {
        return Ok(false);
    }
    if !status.is_success() {
        let why = res.text().await.unwrap_or_default();
        internal(format!(
            "push: {} answered {status}: {:?}",
            to.host_str().unwrap_or_default(),
            why.chars().take(200).collect::<String>()
        ));
    }
    Ok(true)
}

// Long enough for someone with the chat open to have read it, and for a quick run of messages to
// become one notification
const PAUSE: Duration = Duration::from_secs(3);

// Notifications going out at once, each with a database connection of its own
pub static SENDING: Semaphore = Semaphore::const_new(10);

// Tells the other one's phones about a message, unless they've read it by then. It names who wrote,
// never what. The sender doesn't wait for it, and a failure is only logged.
// shortcut: in memory, so a message sent in the 3 seconds before the API stops is never announced; the
// number in the app still shows it. Keep them in a table if that comes to matter
pub fn announce(state: Arc<AppState>, chat: i32, message: i32, to: i32) {
    tokio::spawn(async move {
        tokio::time::sleep(PAUSE).await;
        let Ok(_place) = SENDING.acquire().await else {
            return;
        };
        // Logged where it failed (internal)
        let _ = tell_phones(&state, chat, message, to).await;
    });
}

// The browsers a member is still logged in on and gets notifications on: every one, or only those
// that said yes to messages
pub async fn devices_of(db: &mut Db, user_id: i32, messages: bool) -> ApiResult<Vec<Device>> {
    all_rows(
        db,
        "SELECT d.Id, d.Endpoint, d.P256dh, d.Auth FROM dbo.PushDevices d
         JOIN dbo.Users u ON u.Id = d.UserId AND u.Active = 1 AND u.SessionVersion = d.SessionVersion
         WHERE d.UserId = @P1 AND (@P2 = 0 OR d.Messages = 1)",
        &[&user_id, &messages],
    )
    .await?
    .iter()
    .map(|r| {
        Ok(Device {
            id: col(r, "Id")?,
            endpoint: col::<&str>(r, "Endpoint")?.to_string(),
            p256dh: col::<&str>(r, "P256dh")?.to_string(),
            auth: col::<&str>(r, "Auth")?.to_string(),
        })
    })
    .collect()
}

// Posts one notification to each of them, and forgets the browsers that are gone. public/sw.js shows it
pub async fn send(
    state: &Arc<AppState>,
    db: &mut Db,
    devices: Vec<Device>,
    topic: &str,
    kept: u32,
    text: &serde_json::Value,
) -> ApiResult<()> {
    let mut posts = tokio::task::JoinSet::new();
    for device in devices {
        let (state, topic, text) = (state.clone(), topic.to_string(), text.to_string());
        posts.spawn(async move {
            let there = post(&state, &device, &topic, kept, text.as_bytes()).await;
            matches!(there, Ok(false)).then_some(device.id)
        });
    }
    for gone in posts.join_all().await.into_iter().flatten() {
        db.execute("DELETE FROM dbo.PushDevices WHERE Id = @P1", &[&gone])
            .await
            .map_err(internal)?;
    }
    Ok(())
}

async fn tell_phones(state: &Arc<AppState>, chat: i32, message: i32, to: i32) -> ApiResult<()> {
    let mut db = connect(state).await.map_err(internal)?;
    let devices = devices_of(&mut db, to, true).await?;
    if devices.is_empty() {
        return Ok(());
    }
    let unread = unread_of(&mut db, to).await?;
    let Some(here) = unread.iter().find(|u| u.id == chat) else {
        return Ok(()); // read, deleted, or the coaching has ended
    };
    // A newer one has its own announcement on the way, which counts this one too
    let newer = count_rows(
        &mut db,
        "SELECT COUNT(*) FROM dbo.Messages
         WHERE LinkId = @P1 AND FromCoach = @P2 AND Id > @P3 AND ReadAt IS NULL AND Body <> N''",
        &[&chat, &!here.coach, &message],
    )
    .await?;
    if newer > 0 {
        return Ok(());
    }
    let sender = one_row(
        &mut db,
        "SELECT u.FirstName, me.Language FROM dbo.Coaching c
         JOIN dbo.Users u ON u.Id = IIF(c.CoachId = @P2, c.ClientId, c.CoachId)
         JOIN dbo.Users me ON me.Id = @P2 WHERE c.Id = @P1",
        &[&chat, &to],
    )
    .await?;
    let (title, body) = speaking(sender.as_ref().and_then(Language::saved), || {
        let from = sender
            .as_ref()
            .and_then(|r| r.get::<&str, _>("FirstName"))
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| {
                if here.coach {
                    t("push.aClient")
                } else {
                    t("push.yourPt")
                }
            });
        let title = match here.count {
            1 => fill("push.message", &[("from", &from)]),
            n => fill("push.messages", &[("n", &n), ("from", &from)]),
        };
        (title, t("push.tapToRead"))
    });
    let text = json!({
        "title": title,
        "body": body,
        "chat": chat,
        // The page of the app it opens
        "page": if here.coach { "clients" } else { "coach" },
        // On the app's icon: every chat's
        "unread": unread.iter().map(|u| u.count).sum::<i32>(),
    });
    let topic = format!("chat-{chat}");
    send(state, &mut db, devices, &topic, MESSAGE_KEPT, &text).await
}

#[cfg(test)]
pub mod tests {
    use super::*;

    fn bytes(s: &str) -> Vec<u8> {
        URL_SAFE_NO_PAD.decode(s).unwrap()
    }

    // A test phone: its own key, and what it gives the API (p256dh, auth)
    pub const AUTH: &str = "BTBZMqHH6r4Tts7J_aSIgg";
    pub fn phone() -> (SecretKey, String) {
        let mut own = [0; 32];
        SystemRandom::new().fill(&mut own).unwrap();
        let own = SecretKey::from_slice(&own).unwrap();
        let p256dh = URL_SAFE_NO_PAD.encode(point(&own.public_key()));
        (own, p256dh)
    }

    // What the phone's browser does with a notification that arrives
    pub fn open(phone: &SecretKey, sent: &[u8]) -> serde_json::Value {
        let (salt, ours) = (&sent[..16], &sent[21..86]);
        let api = PublicKey::from_sec1_bytes(ours).unwrap();
        let secret = hkdf(
            &bytes(AUTH),
            phone.diffie_hellman(&api).raw_secret_bytes(),
            &[b"WebPush: info\0", &point(&phone.public_key()), ours],
        );
        let key = hkdf(salt, secret.as_ref(), &[b"Content-Encoding: aes128gcm\0"]);
        let nonce = hkdf(salt, secret.as_ref(), &[b"Content-Encoding: nonce\0"]);
        let key = aead::UnboundKey::new(&aead::AES_128_GCM, &key.as_ref()[..16]).unwrap();
        let nonce = aead::Nonce::try_assume_unique_for_key(&nonce.as_ref()[..12]).unwrap();
        let mut text = sent[86..].to_vec();
        let text = aead::LessSafeKey::new(key)
            .open_in_place(nonce, aead::Aad::empty(), &mut text)
            .unwrap();
        serde_json::from_slice(text.strip_suffix(&[2]).unwrap()).unwrap()
    }

    // The worked example in RFC 8291, section 5: the same keys and salt must give the same bytes
    #[test]
    fn a_notification_is_sealed_as_the_standard_shows() {
        let (browser, auth) = browser_keys(
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
            "BTBZMqHH6r4Tts7J_aSIgg",
        )
        .unwrap();
        let once =
            SecretKey::from_slice(&bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")).unwrap();
        let salt = bytes("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap();
        let text = b"When I grow up, I want to be a watermelon";
        assert_eq!(
            URL_SAFE_NO_PAD.encode(seal(text, &browser, &auth, &once, &salt).unwrap()),
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
        );
    }

    #[test]
    fn only_the_browser_makers_push_services_are_posted_to() {
        for good in [
            "https://fcm.googleapis.com/fcm/send/abc",
            "https://web.push.apple.com/abc",
            "https://updates.push.services.mozilla.com/wpush/v2/abc",
            "https://wns2-sg2p.notify.windows.com/w/?token=abc",
        ] {
            assert!(is_push_service(good), "{good}");
        }
        for bad in [
            "http://web.push.apple.com/abc",
            "https://web.push.apple.com:8443/abc",
            "https://web.push.apple.com@10.0.0.1/abc",
            "https://web.push.apple.com.evil.test/abc",
            "https://evilpush.apple.com/abc",
            "https://fcm.googleapis.com.evil.test/abc",
            "https://127.0.0.1/abc",
            "http://localhost:5080/api/health",
            "file:///etc/passwd",
            "",
        ] {
            assert!(!is_push_service(bad), "{bad}");
        }
    }

    #[test]
    fn a_push_service_can_check_who_is_sending() {
        use p256::ecdsa::{VerifyingKey, signature::Verifier};
        let key = api_key("a secret that is at least 32 characters").unwrap();
        let to = Url::parse("https://web.push.apple.com/abc").unwrap();
        let header = signed(&key, &to, "https://repnetic.app");
        let (jwt, k) = header
            .strip_prefix("vapid t=")
            .unwrap()
            .split_once(", k=")
            .unwrap();
        let (body, signature) = jwt.rsplit_once('.').unwrap();
        VerifyingKey::from_sec1_bytes(&bytes(k))
            .unwrap()
            .verify(
                body.as_bytes(),
                &Signature::from_slice(&bytes(signature)).unwrap(),
            )
            .unwrap();
        let claims: serde_json::Value =
            serde_json::from_slice(&bytes(body.split_once('.').unwrap().1)).unwrap();
        assert_eq!(claims["aud"], "https://web.push.apple.com");
        assert_eq!(claims["sub"], "https://repnetic.app");
        let left = claims["exp"].as_i64().unwrap() - Timestamp::now().as_second();
        assert!(
            (1..=24 * 60 * 60).contains(&left),
            "push services refuse more"
        );
    }
}
