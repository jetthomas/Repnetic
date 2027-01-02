use std::sync::LazyLock;

use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use jiff::Timestamp;
use ring::aead::{AES_256_GCM, Aad, LessSafeKey, NONCE_LEN, Nonce, UnboundKey};
use ring::rand::{SecureRandom, SystemRandom};
use sha2::{Digest, Sha256};
use tokio::sync::Semaphore;
use totp_rs::{Algorithm, Builder, Secret, Totp};
use zxcvbn::{Score, feedback::Warning, zxcvbn};

use crate::state::{ApiResult, Db, all_rows, bad_request, col, internal};
use crate::text::t;

// A real Argon2 hash, so checking a password against it takes as long as a real login
pub static DUMMY_HASH: LazyLock<String> = LazyLock::new(|| {
    Argon2::default()
        .hash_password(b"not-a-real-password")
        .expect("hashing a constant can't fail")
        .to_string()
});

// Caps Argon2 work in flight: each hash takes ~19 MiB and a full core
pub static HASH_SLOTS: LazyLock<Semaphore> =
    LazyLock::new(|| Semaphore::new(std::thread::available_parallelism().map_or(4, |n| n.get())));

// Argon2 is deliberately slow, so it runs off the async threads that serve requests
pub async fn hash_password(password: String) -> ApiResult<String> {
    let _slot = HASH_SLOTS.acquire().await.map_err(internal)?;
    tokio::task::spawn_blocking(move || {
        Argon2::default()
            .hash_password(password.as_bytes())
            .map(|h| h.to_string())
    })
    .await
    .map_err(internal)?
    .map_err(internal)
}

pub async fn password_matches(password: String, stored: String) -> ApiResult<bool> {
    let _slot = HASH_SLOTS.acquire().await.map_err(internal)?;
    tokio::task::spawn_blocking(move || {
        let parsed = PasswordHash::new(&stored)?;
        Ok::<_, argon2::password_hash::Error>(
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok(),
        )
    })
    .await
    .map_err(internal)?
    .map_err(internal)
}

pub fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !email.chars().any(char::is_whitespace)
        // Rejects forms like <a@b.com> or name<a@b.com>, which the mail library reads as a@b.com
        && email.parse::<lettre::Address>().is_ok()
}

// SQL Server's NVARCHAR(n) holds n UTF-16 units; an emoji takes 2
pub fn fits(s: &str, max: usize) -> bool {
    s.encode_utf16().count() <= max
}

// No invisible control characters (null bytes, escape codes) or bidi overrides,
// which can make a name on the Admin screen read as something else. Newlines only where asked for
pub fn plain(s: &str, newlines: bool) -> bool {
    !s.chars().any(|c| {
        (c.is_control() && !(newlines && matches!(c, '\n' | '\r' | '\t')))
            || matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
    })
}

// The length + symbol rule, then rejects guessable passwords (common words, patterns, the user's own name/email)
pub fn check_password(password: &str, user_inputs: &[&str]) -> Result<(), String> {
    if password.chars().count() > 128 {
        return Err(t("passwords.tooLong").into());
    }
    if password.chars().count() < 10 || password.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(t("passwords.tooSimple").into());
    }
    let entropy = zxcvbn(password, user_inputs);
    if entropy.score() >= Score::Four {
        return Ok(());
    }
    let msg = entropy
        .feedback()
        .and_then(|f| f.warning().map(why_weak))
        .unwrap_or("passwords.tooWeak");
    Err(t(msg).into())
}

// zxcvbn only says these in English
fn why_weak(w: Warning) -> &'static str {
    match w {
        Warning::StraightRowsOfKeysAreEasyToGuess => "passwords.rows",
        Warning::ShortKeyboardPatternsAreEasyToGuess => "passwords.keyboard",
        Warning::RepeatsLikeAaaAreEasyToGuess => "passwords.repeats",
        Warning::RepeatsLikeAbcAbcAreOnlySlightlyHarderToGuess => "passwords.repeatedParts",
        Warning::ThisIsATop10Password => "passwords.top10",
        Warning::ThisIsATop100Password => "passwords.top100",
        Warning::ThisIsACommonPassword => "passwords.common",
        Warning::ThisIsSimilarToACommonlyUsedPassword => "passwords.similar",
        Warning::SequencesLikeAbcAreEasyToGuess => "passwords.sequences",
        Warning::RecentYearsAreEasyToGuess => "passwords.years",
        Warning::AWordByItselfIsEasyToGuess => "passwords.word",
        Warning::DatesAreOftenEasyToGuess => "passwords.dates",
        Warning::NamesAndSurnamesByThemselvesAreEasyToGuess => "passwords.namesAlone",
        Warning::CommonNamesAndSurnamesAreEasyToGuess => "passwords.names",
    }
}

// SHA1, 6 digits, 30-second steps: the settings every authenticator app expects
pub fn make_totp(secret: Vec<u8>, email: &str) -> Result<Totp, String> {
    Builder::new()
        .with_algorithm(Algorithm::SHA1)
        .with_digits(6)
        .with_skew(1)
        .with_step_duration(30)
        .with_secret(secret)
        .with_issuer(Some("Repnetic"))
        // ":" separates the app name from the account in the QR code's link, so the library rejects it
        .with_account_name(email.replace(':', ""))
        .build()
        .map_err(|e| format!("{e:?}"))
}

// 32 symbols with no 0/O or 1/I to misread; 32 divides 256 evenly, so % 32 has no bias
pub const ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

pub fn recovery_code() -> String {
    let mut bytes = [0u8; 10];
    SystemRandom::new()
        .fill(&mut bytes)
        .expect("the system's random source works");
    let mut code: String = bytes
        .iter()
        .map(|b| ALPHABET[(b % 32) as usize] as char)
        .collect();
    code.insert(5, '-'); // e.g. K7MQX-3RHPA
    code
}

// Which 30-second step the code belongs to (this one or one either side), if any
pub fn matched_step(totp: &Totp, code: &str, now: u64) -> Option<i64> {
    totp.check(code, now).map(|step| step as i64)
}

// Turns base32 text back into the secret's bytes: for secrets saved before they were sealed (two_factor.rs)
pub fn decode_secret(base32: &str) -> Result<Vec<u8>, String> {
    Secret::try_from_base32(base32)
        .map(|s| s.as_bytes().to_vec())
        .map_err(|e| format!("{e:?}"))
}

// The key 2FA secrets (and Apple's refresh tokens) are sealed with, made from TOTP_KEY in .env
pub fn totp_key(setting: &str) -> LessSafeKey {
    let key = Sha256::digest(setting.as_bytes());
    LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key.as_slice()).expect("SHA-256 is 32 bytes"))
}

// 2FA secrets are stored sealed (AES-256-GCM) with TOTP_KEY, so a copy of the database alone can't
// make anyone's codes. The member's id is sealed in too, so a secret copied onto another member's row
// won't open. A 12-byte nonce, the 20-byte secret and a 16-byte tag: 64 characters of base64,
// which fits Users.TotpSecret (NVARCHAR(64))
pub fn seal_secret(key: &LessSafeKey, user_id: i32, secret: &[u8]) -> String {
    let mut nonce = [0u8; NONCE_LEN];
    SystemRandom::new()
        .fill(&mut nonce)
        .expect("the system's random source works");
    let mut sealed = secret.to_vec();
    key.seal_in_place_append_tag(
        Nonce::assume_unique_for_key(nonce),
        Aad::from(user_id.to_be_bytes()),
        &mut sealed,
    )
    .expect("AES-GCM seals anything this small");
    BASE64.encode([&nonce[..], &sealed].concat())
}

// The secret seal_secret sealed for this member. Err when TOTP_KEY has changed or the row was altered
pub fn open_secret(key: &LessSafeKey, user_id: i32, stored: &str) -> Result<Vec<u8>, String> {
    let bytes = BASE64.decode(stored).map_err(|e| e.to_string())?;
    let (nonce, sealed) = bytes.split_at_checked(NONCE_LEN).ok_or("too short")?;
    let nonce = Nonce::try_assume_unique_for_key(nonce).map_err(|_| "bad nonce")?;
    let mut sealed = sealed.to_vec();
    key.open_in_place(nonce, Aad::from(user_id.to_be_bytes()), &mut sealed)
        .map(|secret| secret.to_vec())
        .map_err(|_| "a sealed secret didn't open: was TOTP_KEY changed?".into())
}

// The TOTP checker for a member's stored (sealed) secret
pub fn totp_for(key: &LessSafeKey, user_id: i32, stored: &str, email: &str) -> ApiResult<Totp> {
    make_totp(open_secret(key, user_id, stored).map_err(internal)?, email).map_err(internal)
}

// Wrong 2FA codes in a row before only a recovery code (or an admin reset link) gets in.
// Each guess hits 3 in a million, so 10 tries give an attacker about a 1 in 33,000 chance
pub const MAX_TOTP_FAILURES: i32 = 10;

const RECOVERY_REFUSED: &str = "passwords.badRecoveryCode";

// Spends one of the member's unused recovery codes. Ok(false) = none of theirs matched
async fn spend_recovery_code(db: &mut Db, id: i32, code: &str) -> ApiResult<bool> {
    let code = code.to_uppercase();
    let rows = all_rows(
        db,
        "SELECT Id, CodeHash FROM dbo.RecoveryCodes WHERE UserId = @P1 AND UsedAt IS NULL",
        &[&id],
    )
    .await?;
    for r in rows {
        let hash: &str = col(&r, "CodeHash")?;
        if !password_matches(code.clone(), hash.to_string()).await? {
            continue;
        }
        let code_id: i32 = col(&r, "Id")?;
        // UsedAt IS NULL again, so two requests racing with one code can't both pass
        let used = db
            .execute(
                "UPDATE dbo.RecoveryCodes SET UsedAt = SYSUTCDATETIME() WHERE Id = @P1 AND UsedAt IS NULL",
                &[&code_id],
            )
            .await
            .map_err(internal)?;
        if used.total() == 0 {
            return Err(bad_request(t(RECOVERY_REFUSED)));
        }
        return Ok(true);
    }
    Ok(false)
}

// Spends one of the user's tries, then accepts the code at most once
pub async fn use_totp_code(db: &mut Db, id: i32, totp: &Totp, code: &str) -> ApiResult<()> {
    // Spends one try before checking (a correct code gives them all back), so the cap
    // survives restarts and racing requests can't get past it
    let reserved = db
        .execute(
            "UPDATE dbo.Users SET TotpFailures = TotpFailures + 1 WHERE Id = @P1 AND TotpFailures < @P2",
            &[&id, &MAX_TOTP_FAILURES],
        )
        .await
        .map_err(internal)?;
    let capped = reserved.total() == 0;
    let too_many = || {
        (
            StatusCode::TOO_MANY_REQUESTS,
            t("passwords.tooManyCodes").to_string(),
        )
    };
    // 400, not 401: the frontend reads 401 as "challenge expired, start over"
    let wrong = || bad_request(t("passwords.badCode"));
    // A recovery code looks like K7MQX-3RHPA. It's checked even past the cap: the cap guards the
    // 6-digit codes, and a recovery code is too long to guess. Without this an admin at the cap
    // has no way back in, since admins can't get reset links
    if code.len() == 11 && code.as_bytes()[5] == b'-' {
        if !spend_recovery_code(db, id, code).await? {
            return Err(if capped {
                too_many()
            } else {
                bad_request(t(RECOVERY_REFUSED))
            });
        }
        db.execute(
            "UPDATE dbo.Users SET TotpFailures = 0 WHERE Id = @P1",
            &[&id],
        )
        .await
        .map_err(internal)?;
        return Ok(());
    }
    if capped {
        return Err(too_many());
    }
    let step = matched_step(totp, code, Timestamp::now().as_second() as u64).ok_or_else(wrong)?;
    // Saves the step only if it's newer than the last one used, so each code works once.
    // One UPDATE means two requests racing with the same code can't both pass.
    let saved = db
        .execute(
            "UPDATE dbo.Users SET LastTotpStep = @P1, TotpFailures = 0 WHERE Id = @P2 AND (LastTotpStep IS NULL OR LastTotpStep < @P1)",
            &[&step, &id],
        )
        .await
        .map_err(internal)?;
    if saved.total() == 0 {
        return Err(wrong());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Made by argon2 0.5 and totp-rs 5, before the upgrade: members' saved passwords and authenticator apps
    #[tokio::test]
    async fn passwords_and_codes_from_before_the_upgrade_still_work() {
        let old = "$argon2id$v=19$m=19456,t=2,p=1$0hI0lt+Yg5fDWWmxeqPN6g$a7VHGZ7lJs8s55u9x8MCI+sDtIXRGADglsFAIJ/Iy4w";
        assert!(
            password_matches("correct horse battery staple".into(), old.into())
                .await
                .unwrap()
        );
        assert!(!password_matches("wrong".into(), old.into()).await.unwrap());
        let totp = make_totp(b"12345678901234567890".to_vec(), "a@b.com").unwrap();
        assert_eq!(totp.generate(1_700_000_000).to_string(), "921300");
    }

    #[test]
    fn recovery_codes_look_right_and_differ() {
        let a = recovery_code();
        assert_eq!(a.len(), 11);
        assert_eq!(a.as_bytes()[5], b'-');
        assert!(
            a.chars()
                .filter(|&c| c != '-')
                .all(|c| ALPHABET.contains(&(c as u8)))
        );
        assert_ne!(a, recovery_code());
    }

    #[test]
    fn rejects_bad_emails_and_passwords() {
        assert!(valid_email("a@b.com"));
        for bad in [
            "",
            "ab.com",
            "@b.com",
            "a@b",
            "a@.com",
            "a@b.",
            "a@b@c.com",
            "a b@c.com",
            "<a@b.com>",
            "x<a@b.com>",
        ] {
            assert!(!valid_email(bad), "{bad:?} should be rejected");
        }
        assert!(plain("Jet Thomas 💪", false));
        assert!(plain("line one\nline two", true));
        for bad in ["a\0b", "a\u{1b}[31mb", "evil\u{202E}nimda", "two\nlines"] {
            assert!(!plain(bad, false), "{bad:?} should be rejected");
        }
        assert!(check_password("short!", &[]).is_err(), "too short");
        assert!(
            check_password("nosymbolsatall123", &[]).is_err(),
            "no symbol"
        );
        assert!(check_password("correct-Horse-battery-staple-9", &[]).is_ok());
        assert!(check_password(&"a!".repeat(65), &[]).is_err(), "too long");
        assert!(
            check_password("jet.thomas@gym.com!", &["jet.thomas@gym.com"]).is_err(),
            "the user's own email is guessable"
        );
    }

    #[test]
    fn length_counts_utf16_units_like_sql_server() {
        assert!(fits(&"a".repeat(100), 100));
        assert!(!fits(&"a".repeat(101), 100));
        assert!(!fits(&"😀".repeat(51), 100), "an emoji takes 2 units");
    }

    #[test]
    fn a_sealed_secret_opens_only_with_its_key_for_its_member() {
        let key = totp_key("a-test-totp-key-that-is-32-chars-long");
        let secret = Secret::generate().as_bytes().to_vec();
        let sealed = seal_secret(&key, 7, &secret);
        assert_eq!(sealed.len(), 64, "fits Users.TotpSecret");
        assert!(!sealed.contains(&Secret::from(secret.clone()).to_base32()));
        assert_eq!(open_secret(&key, 7, &sealed).unwrap(), secret);
        assert_ne!(
            seal_secret(&key, 7, &secret),
            sealed,
            "a new nonce each time"
        );
        assert!(
            open_secret(&key, 8, &sealed).is_err(),
            "copied onto another member"
        );
        let other = totp_key("another-test-totp-key-of-32-chars-long");
        assert!(open_secret(&other, 7, &sealed).is_err(), "another key");
        let mut tampered = sealed.into_bytes();
        tampered[20] = if tampered[20] == b'A' { b'B' } else { b'A' };
        let tampered = String::from_utf8(tampered).unwrap();
        assert!(open_secret(&key, 7, &tampered).is_err(), "altered");
        // an old plain base32 secret doesn't open either: start-up seals those first
        let plain = Secret::from(secret).to_base32();
        assert_eq!(plain.len(), 32);
        assert!(open_secret(&key, 7, &plain).is_err());
    }

    #[test]
    fn matched_step_finds_the_codes_time_step() {
        let totp = make_totp(Secret::generate().as_bytes().to_vec(), "a@b.com").unwrap();
        let now = 1_700_000_000;
        assert_eq!(
            matched_step(&totp, &totp.generate(now).to_string(), now),
            Some((now / 30) as i64)
        );
        assert_eq!(
            matched_step(&totp, &totp.generate(now - 30).to_string(), now),
            Some((now / 30 - 1) as i64)
        );
        assert_eq!(
            matched_step(&totp, &totp.generate(now - 90).to_string(), now),
            None
        );
    }
}
