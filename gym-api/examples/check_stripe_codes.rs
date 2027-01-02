// Checks that STRIPE_KEY (gym-api/.env) can do what Admin's discount codes need, against the real
// Stripe: the calls src/discounts.rs makes, then it tidies up after itself. Run it in gym-api:
//   cargo run --example check_stripe_codes            a test key (rk_test_, sk_test_)
//   cargo run --example check_stripe_codes -- --live  the live key
// With the live key it makes a real code for a moment (1% off, 1 use, ending in an hour), then
// turns it off and deletes its coupon. A failed step prints Stripe's answer, which names the
// permission the key is missing: add it in the Dashboard (API keys, the key's ⋯, Edit key)
use std::process::ExitCode;

use reqwest::Method;
use serde_json::Value;

const API: &str = "https://api.stripe.com/v1";
// The same as API_VERSION in src/stripe.rs, so Stripe answers as it does the API
const VERSION: &str = "2026-11-18.endive";

struct Stripe {
    http: reqwest::Client,
    key: String,
}

impl Stripe {
    async fn call(
        &self,
        method: Method,
        path: &str,
        form: &[(&str, &str)],
    ) -> Result<Value, String> {
        let req = self
            .http
            .request(method.clone(), format!("{API}/{path}"))
            .basic_auth(&self.key, None::<&str>)
            .header("Stripe-Version", VERSION);
        let req = if method == Method::GET {
            req.query(form)
        } else {
            req.form(form)
        };
        let res = req.send().await.map_err(|e| e.to_string())?;
        let status = res.status();
        let body: Value = res.json().await.map_err(|e| e.to_string())?;
        if status.is_success() {
            Ok(body)
        } else {
            Err(format!(
                "Stripe answered {status}: {}",
                body["error"]["message"].as_str().unwrap_or("(no message)")
            ))
        }
    }
}

// Prints one step's result; true if it worked
fn report(step: &str, result: &Result<Value, String>) -> bool {
    match result {
        Ok(_) => println!("  ok    {step}"),
        Err(e) => println!("  FAIL  {step}\n        {e}"),
    }
    result.is_ok()
}

#[tokio::main]
async fn main() -> ExitCode {
    let _ = dotenvy::dotenv();
    let Ok(key) = std::env::var("STRIPE_KEY") else {
        eprintln!("No STRIPE_KEY. Run this in gym-api, next to its .env.");
        return ExitCode::FAILURE;
    };
    let live = key.contains("_live_");
    if live && !std::env::args().any(|a| a == "--live") {
        eprintln!(
            "STRIPE_KEY is the live key. To check it, run: cargo run --example check_stripe_codes -- --live\n\
             It makes a real code for a moment (1% off, 1 use), then turns it off and deletes it."
        );
        return ExitCode::FAILURE;
    }
    // Only the end of the key, as the Dashboard shows it
    let tail = &key[key.len().saturating_sub(4)..];
    println!(
        "Checking the {} Stripe key ending {tail}",
        if live { "live" } else { "test" }
    );
    let stripe = Stripe {
        // A stalled connection fails the step instead of hanging the check
        http: reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .expect("an HTTP client"),
        key,
    };

    let mut all_ok = report(
        "List codes (Promotion Codes: Read, Coupons: Read)",
        &stripe
            .call(
                Method::GET,
                "promotion_codes",
                &[("limit", "1"), ("expand[]", "data.promotion.coupon")],
            )
            .await,
    );

    let coupon = stripe
        .call(
            Method::POST,
            "coupons",
            &[
                ("percent_off", "1"),
                ("duration", "once"),
                ("name", "BarMetric key check"),
            ],
        )
        .await;
    if !report("Make a coupon (Coupons: Write)", &coupon) {
        // Only a 4xx is a sure refusal. No answer (timeout, dropped connection) or a 5xx means
        // Stripe may have made it anyway
        if matches!(&coupon, Err(e) if e.starts_with("Stripe answered 4")) {
            println!("\nThe key can't make codes yet. Nothing was made.");
        } else {
            println!(
                "\nStripe didn't confirm either way, so a coupon may have been made: delete any \"BarMetric key check\" coupon in the Dashboard (Product catalogue, Coupons)."
            );
        }
        return ExitCode::FAILURE;
    }
    let coupon_id = coupon.unwrap()["id"]
        .as_str()
        .unwrap_or_default()
        .to_string();

    let now = jiff::Timestamp::now().as_second();
    let code = format!("KEYCHECK{}", now % 1_000_000);
    let ends = (now + 3600).to_string();
    let promo = stripe
        .call(
            Method::POST,
            "promotion_codes",
            &[
                ("promotion[type]", "coupon"),
                ("promotion[coupon]", &coupon_id),
                ("code", &code),
                ("max_redemptions", "1"),
                ("expires_at", &ends),
            ],
        )
        .await;
    all_ok &= report("Make a code (Promotion Codes: Write)", &promo);
    if let Ok(promo) = &promo {
        let path = format!(
            "promotion_codes/{}",
            promo["id"].as_str().unwrap_or_default()
        );
        all_ok &= report(
            "Turn the code off (Promotion Codes: Write)",
            &stripe
                .call(Method::POST, &path, &[("active", "false")])
                .await,
        );
    }

    // Tidy up: a deleted coupon's code can't be used either
    let deleted = stripe
        .call(Method::DELETE, &format!("coupons/{coupon_id}"), &[])
        .await;
    if !report("Delete the check's coupon (Coupons: Write)", &deleted) {
        println!(
            "        Delete coupon {coupon_id} in the Dashboard (Product catalogue, Coupons)."
        );
        all_ok = false;
    }

    if all_ok {
        println!("\nAll good: this key can list, make and turn off discount codes.");
        ExitCode::SUCCESS
    } else {
        println!("\nAdd the permissions named above to this key, then run this again.");
        ExitCode::FAILURE
    }
}
