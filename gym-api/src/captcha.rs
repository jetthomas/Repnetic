use std::net::IpAddr;

use axum::http::StatusCode;
use serde::Deserialize;

use crate::state::{ApiResult, AppState, bad_request};
use crate::text::t;

pub const VERIFY_URL: &str = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

// Cloudflare Turnstile, the captcha on sign-up, login, reactivate and forgot password (TURNSTILE_SECRET)
pub struct Turnstile {
    pub secret: String,
    pub verify_url: String,
}

// Checks a form's captcha token, once .env has set the captcha up
pub async fn check_captcha(state: &AppState, token: Option<&str>, ip: IpAddr) -> ApiResult<()> {
    match &state.turnstile {
        Some(t) => t.check(&state.http, token, ip).await,
        None => Ok(()),
    }
}

#[derive(Deserialize)]
struct Answer {
    success: bool,
    // Cloudflare's reasons for a no, such as timeout-or-duplicate for a token sent twice
    #[serde(default, rename = "error-codes")]
    error_codes: Vec<String>,
}

impl Turnstile {
    // Asks Cloudflare whether the form's token came from a person passing the check. A token works
    // once, so a bot can't solve one and reuse it. Cloudflare down means nobody
    // gets through those forms, not that they go unchecked
    pub async fn check(
        &self,
        http: &reqwest::Client,
        token: Option<&str>,
        ip: IpAddr,
    ) -> ApiResult<()> {
        // None from an app built before the captcha: reloading gets the new one
        let Some(token) = token.filter(|t| !t.is_empty() && t.len() <= 2048) else {
            return Err(bad_request(t("captcha.reload")));
        };
        let unavailable = |why: String| {
            eprintln!("captcha check: {why}");
            (
                StatusCode::SERVICE_UNAVAILABLE,
                t("captcha.unavailable").to_string(),
            )
        };
        let res = http
            .post(&self.verify_url)
            .form(&[
                ("secret", self.secret.as_str()),
                ("response", token),
                ("remoteip", &ip.to_string()),
            ])
            .send()
            .await
            .map_err(|e| unavailable(e.to_string()))?;
        // A wrong TURNSTILE_SECRET is a 400, and Cloudflare's answer says so (invalid-input-secret)
        if !res.status().is_success() {
            let status = res.status();
            return Err(unavailable(format!(
                "{status} {}",
                res.text().await.unwrap_or_default()
            )));
        }
        let answer: Answer = res.json().await.map_err(|e| unavailable(e.to_string()))?;
        if answer.success {
            Ok(())
        } else {
            eprintln!("captcha check failed: {}", answer.error_codes.join(", "));
            Err(bad_request(t("captcha.failed")))
        }
    }
}

#[cfg(test)]
mod tests {
    use std::{
        collections::HashMap,
        sync::{Arc, Mutex},
    };

    use axum::{Form, Json, Router, routing::post};
    use serde_json::json;

    use super::*;

    type Seen = Arc<Mutex<Vec<HashMap<String, String>>>>;

    // A stand-in for Cloudflare's siteverify: passes the token "good", fails any other, and answers
    // a wrong secret with a 400, as Cloudflare does
    async fn fake_cloudflare(seen: Seen) -> Turnstile {
        let app = Router::new().route(
            "/siteverify",
            post(move |Form(f): Form<HashMap<String, String>>| async move {
                let success = f["response"] == "good";
                let status = if f["secret"] == "the-secret" {
                    StatusCode::OK
                } else {
                    StatusCode::BAD_REQUEST
                };
                seen.lock().unwrap().push(f);
                let codes = if status == StatusCode::OK {
                    json!([])
                } else {
                    json!(["invalid-input-secret"])
                };
                (
                    status,
                    Json(json!({ "success": success, "error-codes": codes })),
                )
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/siteverify", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        Turnstile {
            secret: "the-secret".into(),
            verify_url: url,
        }
    }

    #[tokio::test]
    async fn only_a_token_cloudflare_passes_gets_through() {
        let seen = Seen::default();
        let t = fake_cloudflare(seen.clone()).await;
        let http = reqwest::Client::new();
        let ip: IpAddr = "203.0.113.7".parse().unwrap();

        assert!(t.check(&http, Some("good"), ip).await.is_ok());
        let sent = seen.lock().unwrap()[0].clone();
        assert_eq!(sent["secret"], "the-secret");
        assert_eq!(sent["remoteip"], "203.0.113.7");

        let failed = t.check(&http, Some("bad"), ip).await.unwrap_err();
        assert_eq!(failed.0, StatusCode::BAD_REQUEST);

        for missing in [None, Some(""), Some(&*"x".repeat(2049))] {
            let err = t.check(&http, missing, ip).await.unwrap_err();
            assert_eq!(err.1, "Reload the page and try again.");
        }
        assert_eq!(seen.lock().unwrap().len(), 2, "no call without a token");

        let wrong_secret = Turnstile {
            secret: "another-widgets-secret".into(),
            ..t
        };
        let err = wrong_secret
            .check(&http, Some("good"), ip)
            .await
            .unwrap_err();
        assert_eq!(
            err.0,
            StatusCode::SERVICE_UNAVAILABLE,
            "our setup, not the member, is wrong"
        );
    }

    #[tokio::test]
    async fn cloudflare_unreachable_refuses() {
        let t = Turnstile {
            secret: "the-secret".into(),
            // Nothing listens on port 9 here
            verify_url: "http://127.0.0.1:9/siteverify".into(),
        };
        let err = t
            .check(&reqwest::Client::new(), Some("good"), [127, 0, 0, 1].into())
            .await
            .unwrap_err();
        assert_eq!(err.0, StatusCode::SERVICE_UNAVAILABLE);
    }
}
