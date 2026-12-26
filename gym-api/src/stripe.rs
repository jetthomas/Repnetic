// Talks to Stripe's REST API. Stripe has no official Rust library, so this is a thin wrapper:
// form-encoded requests in, JSON out. Docs: https://docs.stripe.com/api
use axum::http::StatusCode;
use hmac::{Hmac, KeyInit, Mac};
use serde_json::Value;
use sha2::Sha256;

use crate::state::{ApiResult, AppState, internal};
use crate::text::t;

// Pinned so a change on Stripe's side can't alter the JSON this code reads.
// Upgrade on purpose: https://docs.stripe.com/upgrades
pub const API_VERSION: &str = "2026-11-18.endive";

// POST <stripe_url>/<path>. `once` = an Idempotency-Key: the same key twice
// returns the first answer instead of doing the work again
pub async fn post(
    state: &AppState,
    path: &str,
    form: &[(&str, &str)],
    once: Option<&str>,
) -> ApiResult<Value> {
    let mut req = state
        .http
        .post(format!("{}/{path}", state.stripe_url))
        .form(form);
    if let Some(key) = once {
        req = req.header("Idempotency-Key", key);
    }
    send(state, req).await
}
// GET <stripe_url>/<path>?<query>
pub async fn get(state: &AppState, path: &str, query: &[(&str, &str)]) -> ApiResult<Value> {
    let req = state
        .http
        .get(format!("{}/{path}", state.stripe_url))
        .query(query);
    send(state, req).await
}

async fn send(state: &AppState, req: reqwest::RequestBuilder) -> ApiResult<Value> {
    let res = req
        // The key is the username with no password, as in Stripe's curl examples (-u "sk_...:")
        .basic_auth(&state.stripe_key, None::<&str>)
        .header("Stripe-Version", API_VERSION)
        .send()
        .await
        .map_err(down)?;
    let status = res.status();
    if status.is_server_error() {
        return Err(down(status));
    }
    let body: Value = res.json().await.map_err(down)?;
    if !status.is_success() {
        // Logged in full on the server; the member only sees t("shared.server")
        return Err(internal(format!(
            "Stripe answered {status}: {}",
            body["error"]["message"]
        )));
    }
    Ok(body)
}

// Stripe didn't answer. 500, not 503: the app takes a 503 as Repnetic's own server being away
fn down<E: std::fmt::Display>(e: E) -> (StatusCode, String) {
    let (status, _) = internal(format!("Stripe: {e}"));
    (status, t("billing.stripeDown").to_string())
}

// True when a webhook really came from Stripe: https://docs.stripe.com/webhooks#verify-manually
// The Stripe-Signature header looks like t=1798765432,v1=5257a8...,v1=38c9f7...
pub fn verify_signature(header: &str, body: &[u8], secret: &str, now: i64) -> bool {
    let mut timestamp = None;
    let mut signatures = Vec::new();
    for part in header.split(',') {
        match part.trim().split_once('=') {
            Some(("t", t)) => timestamp = t.parse::<i64>().ok(),
            // Only v1: other schemes (v0) must be ignored, or an attacker could pick a weaker one
            Some(("v1", sig)) => signatures.push(sig),
            _ => {}
        }
    }
    let Some(t) = timestamp else { return false };
    // Older than 5 minutes (Stripe's own libraries' tolerance) = maybe a replayed request.
    // abs_diff, not (now - t).abs(): a faked t far below zero would overflow, which panics in debug builds
    if now.abs_diff(t) > 300 {
        return false;
    }
    signatures.iter().any(|sig| {
        let Ok(expected) = hex::decode(sig) else {
            return false;
        };
        let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes())
            .expect("HMAC takes a key of any length");
        // The signed payload is "<t>.<the raw body>"
        mac.update(t.to_string().as_bytes());
        mac.update(b".");
        mac.update(body);
        // verify_slice compares in constant time, so timing can't leak how much of a guess matched
        mac.verify_slice(&expected).is_ok()
    })
}

// Signs the way Stripe does, to test the checker and the webhook against
#[cfg(test)]
pub(crate) fn sign(t: i64, body: &[u8], secret: &str) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(format!("{t}.").as_bytes());
    mac.update(body);
    hex::encode(mac.finalize().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_stripes_recent_signature_passes() {
        let secret = "whsec_test";
        let body = br#"{"id":"evt_1","type":"invoice.paid"}"#;
        let now = 1_798_765_432;
        let good = sign(now, body, secret);
        let header = format!("t={now},v1={good}");
        assert!(verify_signature(&header, body, secret, now));
        assert!(
            verify_signature(&format!("t={now},v1=00ff,v1={good}"), body, secret, now),
            "any one v1 may match"
        );
        assert!(
            !verify_signature(&header, br#"{"id":"evt_2"}"#, secret, now),
            "changed body"
        );
        assert!(
            !verify_signature(&header, body, "whsec_other", now),
            "wrong secret"
        );
        assert!(
            !verify_signature(&header, body, secret, now + 301),
            "older than 5 minutes"
        );
        assert!(
            !verify_signature(&format!("t={now},v0={good}"), body, secret, now),
            "v0 is ignored"
        );
        assert!(!verify_signature("", body, secret, now), "no header");
        for t in [i64::MIN, i64::MAX] {
            assert!(
                !verify_signature(&format!("t={t},v1={good}"), body, secret, now),
                "t={t} is refused, not a panic"
            );
        }
    }
}
