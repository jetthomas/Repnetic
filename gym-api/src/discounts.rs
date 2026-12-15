// Discount codes for Plus. Admins make, list and turn them off here; members type them on Stripe's
// payment page (allow_promotion_codes in create_checkout). Stripe keeps them, so there's no table: a
// coupon is the discount, a promotion code the word members type for it.
// Guide: https://docs.stripe.com/billing/subscriptions/coupons
use std::sync::Arc;

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::Utc;
use serde_json::Value;

use crate::extractors::AdminUser;
use crate::models::{DiscountCode, NewDiscount};
use crate::state::{ApiResult, AppState, Db, allow, bad_request, internal};
use crate::stripe;

// Stripe's own limit on how far ahead a coupon can end
const MOST_AHEAD_SECS: i64 = 5 * 365 * 24 * 60 * 60;

// Each route calls Stripe, whose rate limit the whole app shares: 20 at once, then one every 2 s
async fn discount_limit(db: &mut Db, admin_id: i32) -> ApiResult<()> {
    if !allow(db, &format!("discounts:{admin_id}"), 2, 20).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Too many tries. Wait a moment and try again.".into(),
        ));
    }
    Ok(())
}

// The form's values, checked before Stripe sees them. Returns the code in capitals, or "" for Stripe
// to make one up. Members can type it either way: Stripe matches codes whatever their case
pub fn check_discount(d: &NewDiscount, now: i64) -> Result<String, &'static str> {
    let code = d.code.trim().to_uppercase();
    let fits = code.is_empty()
        || ((3..=20).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric()));
    if !fits {
        return Err("Use 3 to 20 letters and numbers, or leave it empty.");
    }
    if !(1..=100).contains(&d.percent_off) {
        return Err("Enter a percent from 1 to 100.");
    }
    match (d.duration.as_str(), d.months) {
        ("once" | "forever", _) | ("repeating", Some(1..=36)) => {}
        ("repeating", _) => return Err("Enter 1 to 36 months."),
        _ => return Err("Pick how long the discount lasts."),
    }
    if d.max_uses == Some(0) {
        return Err("Enter 1 or more uses, or leave it empty.");
    }
    if let Some(t) = d.expires_at
        && (t <= now || t > now + MOST_AHEAD_SECS)
    {
        return Err("Pick a last day from today, up to 5 years ahead.");
    }
    Ok(code)
}

// A promotion code and its coupon, as Stripe sends them. None for anything this app can't show:
// a coupon that wasn't sent whole, or a promotion of another kind
fn discount_of(promo: &Value, coupon: &Value) -> Option<DiscountCode> {
    Some(DiscountCode {
        id: promo["id"].as_str()?.to_string(),
        code: promo["code"].as_str()?.to_string(),
        active: promo["active"].as_bool()?,
        percent_off: coupon["percent_off"].as_f64(),
        duration: coupon["duration"].as_str()?.to_string(),
        months: coupon["duration_in_months"].as_i64(),
        uses: promo["times_redeemed"].as_i64()?,
        max_uses: promo["max_redemptions"].as_i64(),
        expires_at: promo["expires_at"].as_i64(),
    })
}

// Every code, newest first, each with its coupon
pub async fn list_discounts(
    State(state): State<Arc<AppState>>,
    AdminUser(admin_id, mut db): AdminUser,
) -> ApiResult<Json<Vec<DiscountCode>>> {
    discount_limit(&mut db, admin_id).await?;
    let mut codes = Vec::new();
    let mut after = String::new();
    // shortcut: stops at 1,000 codes (10 pages); add a search box if there are ever more
    for _ in 0..10 {
        let mut query = vec![("limit", "100"), ("expand[]", "data.promotion.coupon")];
        if !after.is_empty() {
            query.push(("starting_after", &after));
        }
        let page = stripe::get(&state, "promotion_codes", &query).await?;
        let data = page["data"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        codes.extend(
            data.iter()
                .filter_map(|p| discount_of(p, &p["promotion"]["coupon"])),
        );
        match data.last().and_then(|p| p["id"].as_str()) {
            Some(id) if page["has_more"] == true => after = id.to_string(),
            _ => break,
        }
    }
    Ok(Json(codes))
}

pub async fn create_discount(
    State(state): State<Arc<AppState>>,
    AdminUser(admin_id, mut db): AdminUser,
    Json(body): Json<NewDiscount>, // Json must be the last argument
) -> ApiResult<(StatusCode, Json<DiscountCode>)> {
    let code = check_discount(&body, Utc::now().timestamp()).map_err(bad_request)?;
    discount_limit(&mut db, admin_id).await?;
    // Stripe refuses a second active code with the same word, but only with an error the member can't
    // be shown, and only after the coupon is made. Asking first keeps both from happening
    if !code.is_empty() {
        let same = stripe::get(
            &state,
            "promotion_codes",
            &[("code", &code), ("active", "true"), ("limit", "1")],
        )
        .await?;
        if same["data"].as_array().is_some_and(|d| !d.is_empty()) {
            return Err((
                StatusCode::CONFLICT,
                format!("{code} is already a code. Pick another."),
            ));
        }
    }
    let percent = body.percent_off.to_string();
    let months = body.months.map(|m| m.to_string());
    // Shown to the member on Stripe's payment page and their receipts
    let name = format!("{percent}% off");
    let mut form = vec![
        ("percent_off", percent.as_str()),
        ("duration", body.duration.as_str()),
        ("name", name.as_str()),
    ];
    if body.duration == "repeating"
        && let Some(m) = &months
    {
        form.push(("duration_in_months", m.as_str()));
    }
    let coupon = stripe::post(&state, "coupons", &form, None).await?;
    let coupon_id = coupon["id"]
        .as_str()
        .ok_or_else(|| internal("coupon has no id"))?;

    let max_uses = body.max_uses.map(|n| n.to_string());
    let expires_at = body.expires_at.map(|t| t.to_string());
    let mut form = vec![
        ("promotion[type]", "coupon"),
        ("promotion[coupon]", coupon_id),
    ];
    if !code.is_empty() {
        form.push(("code", code.as_str()));
    }
    if let Some(n) = &max_uses {
        form.push(("max_redemptions", n.as_str()));
    }
    if let Some(t) = &expires_at {
        form.push(("expires_at", t.as_str()));
    }
    // If this fails the coupon stays behind unused: members can only redeem a promotion code
    let promo = stripe::post(&state, "promotion_codes", &form, None).await?;
    let made = discount_of(&promo, &coupon).ok_or_else(|| internal("odd promotion code"))?;
    Ok((StatusCode::CREATED, Json(made)))
}

// Stops new members using it. Those already on the discount keep it until it runs out
pub async fn turn_off_discount(
    State(state): State<Arc<AppState>>,
    AdminUser(admin_id, mut db): AdminUser,
    Path(id): Path<String>,
) -> ApiResult<StatusCode> {
    // It goes into Stripe's address, so nothing but a promotion code's id may reach it
    let ok = id
        .strip_prefix("promo_")
        .is_some_and(|rest| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_alphanumeric()));
    if !ok {
        return Err((StatusCode::NOT_FOUND, "No such code.".into()));
    }
    discount_limit(&mut db, admin_id).await?;
    stripe::post(
        &state,
        &format!("promotion_codes/{id}"),
        &[("active", "false")],
        None,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn new(code: &str, percent_off: u32, duration: &str, months: Option<u32>) -> NewDiscount {
        NewDiscount {
            code: code.into(),
            percent_off,
            duration: duration.into(),
            months,
            max_uses: None,
            expires_at: None,
        }
    }

    #[test]
    fn a_good_code_comes_back_in_capitals() {
        assert_eq!(
            check_discount(&new(" summer20 ", 20, "once", None), NOW),
            Ok("SUMMER20".into())
        );
        assert_eq!(
            check_discount(&new("", 100, "forever", None), NOW),
            Ok(String::new()),
            "empty: Stripe makes one up"
        );
        assert!(check_discount(&new("ABC", 1, "repeating", Some(36)), NOW).is_ok());
    }

    #[test]
    fn bad_values_are_refused() {
        for code in ["AB", "ABCDEFGHIJKLMNOPQRSTU", "SUMMER-20", "ÉTÉ20", "a b c"] {
            assert!(
                check_discount(&new(code, 20, "once", None), NOW).is_err(),
                "{code}"
            );
        }
        for pct in [0, 101] {
            assert!(check_discount(&new("OK1", pct, "once", None), NOW).is_err());
        }
        for months in [None, Some(0), Some(37)] {
            assert!(check_discount(&new("OK1", 20, "repeating", months), NOW).is_err());
        }
        assert!(check_discount(&new("OK1", 20, "weekly", None), NOW).is_err());

        let mut d = new("OK1", 20, "once", None);
        d.max_uses = Some(0);
        assert!(check_discount(&d, NOW).is_err(), "no uses");
        d.max_uses = Some(1);
        for t in [NOW, NOW + MOST_AHEAD_SECS + 1] {
            d.expires_at = Some(t);
            assert!(check_discount(&d, NOW).is_err(), "ends at {t}");
        }
        d.expires_at = Some(NOW + 1);
        assert!(check_discount(&d, NOW).is_ok());
    }

    #[test]
    fn a_stripe_code_reads_as_the_app_shows_it() {
        let promo = serde_json::json!({ "id": "promo_1", "code": "SUMMER20", "active": true,
            "times_redeemed": 4, "max_redemptions": 50, "expires_at": 1_900_000_000 });
        let coupon = serde_json::json!({ "percent_off": 20.0, "duration": "repeating",
            "duration_in_months": 3 });
        let d = discount_of(&promo, &coupon).unwrap();
        assert_eq!(
            (d.code.as_str(), d.percent_off, d.months, d.uses, d.max_uses),
            ("SUMMER20", Some(20.0), Some(3), 4, Some(50))
        );
        assert!(
            discount_of(&promo, &Value::String("coupon_id".into())).is_none(),
            "a coupon that wasn't expanded"
        );
    }
}
