// Repnetic Plus: joining (Checkout), managing (Customer Portal) and keeping the database in step
// with Stripe (the webhook). Guide: https://docs.stripe.com/billing/subscriptions/build-subscriptions
use std::{
    sync::{Arc, Mutex, PoisonError},
    time::Duration,
};

use axum::{
    Json,
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::{DateTime, NaiveDateTime, Utc};
use serde_json::Value;
use tiberius::Row;
use tokio::{sync::OnceCell, time::Instant};

use crate::extractors::{AuthUser, PLUS_STATUSES};
use crate::models::{CheckoutChoice, PlusPrice, RedirectUrl};
use crate::state::{
    ApiResult, AppState, Db, allow, bad_request, col, connect, internal, one_row,
    send_mail_reply_to,
};
use crate::stripe;

// A new Checkout only makes sense with no subscription, or one that has fully ended.
// Anything else (active, past_due, paused...) is changed in the Customer Portal instead
pub fn can_join(status: Option<&str>) -> bool {
    matches!(status, None | Some("canceled" | "incomplete_expired"))
}

fn already_joined() -> (StatusCode, String) {
    (
        StatusCode::CONFLICT,
        "You already have Plus. Use Manage membership to change it.".to_string(),
    )
}

// Each member route here calls Stripe, whose rate limit the whole app shares, so one member can't
// spend it: 5 at once, then one more every 10 s
async fn billing_limit(db: &mut Db, user_id: i32) -> ApiResult<()> {
    if !allow(db, &format!("billing:{user_id}"), 10, 5).await? {
        return Err((
            StatusCode::TOO_MANY_REQUESTS,
            "Too many tries. Wait a moment and try again.".into(),
        ));
    }
    Ok(())
}

// The member's Stripe customer id: one per member, made the first time they join and reused
// after that. `row` is their Users row (Email, StripeCustomerId)
async fn stripe_customer(
    state: &AppState,
    db: &mut Db,
    row: &Row,
    user_id: i32,
) -> ApiResult<String> {
    if let Some(id) = row.get::<&str, _>("StripeCustomerId") {
        // MembershipStatus waits on the webhook; Stripe already knows about a payment made seconds ago,
        // so a member who taps Upgrade again before the webhook lands isn't charged twice
        let subs = subscriptions(state, id).await?;
        if !can_join(best_subscription(&subs, plus_product(state).await?).0) {
            return Err(already_joined());
        }
        return Ok(id.to_string());
    }
    let email: &str = col(row, "Email")?;
    let user = user_id.to_string();
    // The Idempotency-Key makes a double tap return the same customer, not a second one
    let made = stripe::post(
        state,
        "customers",
        &[("email", email), ("metadata[user_id]", &user)],
        Some(&format!("gymapp-customer-{user_id}")),
    )
    .await?;
    let id = made["id"]
        .as_str()
        .ok_or_else(|| internal("customer has no id"))?
        .to_string();
    db.execute(
        "UPDATE dbo.Users SET StripeCustomerId = @P1 WHERE Id = @P2",
        &[&id.as_str(), &user_id],
    )
    .await
    .map_err(internal)?;
    Ok(id)
}

// Starts a Checkout Session and returns the address of Stripe's payment page
pub async fn create_checkout(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
    choice: Option<Json<CheckoutChoice>>,
) -> ApiResult<Json<RedirectUrl>> {
    billing_limit(&mut db, user_id).await?;
    // The price comes from .env, never from the request, so nobody can choose their own
    let price = if choice.is_some_and(|c| c.yearly) {
        yearly_price(&state)
            .await
            .and_then(|p| p["id"].as_str())
            .ok_or_else(|| bad_request("Plus can't be paid yearly right now. Pick monthly."))?
    } else {
        &state.stripe_price_id
    };
    let row = one_row(
        &mut db,
        "SELECT Email, IsAdmin, StripeCustomerId, MembershipStatus FROM dbo.Users WHERE Id = @P1",
        &[&user_id],
    )
    .await?
    .ok_or_else(|| internal("user missing"))?;
    if col::<bool>(&row, "IsAdmin")? {
        return Err((StatusCode::CONFLICT, "Admins get Plus for free.".into()));
    }
    if !can_join(row.get("MembershipStatus")) {
        return Err(already_joined());
    }
    let customer = stripe_customer(&state, &mut db, &row, user_id).await?;
    // A payment page from an earlier tap stays open for 24 hours, and paying it as well would start a
    // second subscription, so close any still open first. Stripe refuses to close one paid meanwhile,
    // which stops this checkout too: they've just joined
    let open = stripe::get(
        &state,
        "checkout/sessions",
        &[("customer", &customer), ("status", "open"), ("limit", "10")],
    )
    .await?;
    for s in open["data"].as_array().into_iter().flatten() {
        if let Some(id) = s["id"].as_str() {
            stripe::post(&state, &format!("checkout/sessions/{id}/expire"), &[], None).await?;
        }
    }
    let success_url = format!("{}/?membership=done", state.frontend_url);
    let cancel_url = format!("{}/?membership=cancelled", state.frontend_url);
    // No payment_method_types: Stripe picks the methods to offer from your Dashboard settings
    let session = stripe::post(
        &state,
        "checkout/sessions",
        &[
            ("mode", "subscription"),
            ("customer", &customer),
            ("line_items[0][price]", price),
            ("line_items[0][quantity]", "1"),
            ("success_url", &success_url),
            ("cancel_url", &cancel_url),
            // A tick box: "I agree to the Terms of Service", linked to the terms URL set in the Stripe
            // Dashboard (Settings, Public details). Stripe refuses the session until that URL is set
            ("consent_collection[terms_of_service]", "required"),
            // An "Add promotion code" link, for the codes admins make (discounts.rs)
            ("allow_promotion_codes", "true"),
        ],
        None,
    )
    .await?;
    let url = session["url"]
        .as_str()
        .ok_or_else(|| internal("session has no url"))?;
    Ok(Json(RedirectUrl {
        url: url.to_string(),
    }))
}

// A Customer Portal link, where the member cancels or changes their card
pub async fn create_portal(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<Json<RedirectUrl>> {
    billing_limit(&mut db, user_id).await?;
    let customer = saved_customer(&mut db, user_id)
        .await?
        .ok_or_else(|| (StatusCode::CONFLICT, "Join Plus first.".to_string()))?;
    let return_url = format!("{}/", state.frontend_url);
    let session = stripe::post(
        &state,
        "billing_portal/sessions",
        &[("customer", &customer), ("return_url", &return_url)],
        None,
    )
    .await?;
    let url = session["url"]
        .as_str()
        .ok_or_else(|| internal("portal session has no url"))?;
    Ok(Json(RedirectUrl {
        url: url.to_string(),
    }))
}

// Called when the member is back from paying: reads Stripe now instead of waiting on the webhook,
// which can be late or fail (a wrong secret, or the API was down when Stripe sent it)
pub async fn sync_billing(
    State(state): State<Arc<AppState>>,
    AuthUser(user_id, mut db): AuthUser,
) -> ApiResult<StatusCode> {
    billing_limit(&mut db, user_id).await?;
    // No customer = never started a checkout, so Stripe has nothing for them
    if let Some(customer) = saved_customer(&mut db, user_id).await? {
        sync_customer(&state, &customer).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

// The member's Plus status as Stripe has it now, saved first. For leaving: a webhook that never
// arrived would otherwise let someone still billed deactivate or delete, and lose the way to cancel.
// It calls Stripe like the routes above, so it spends the same budget (billing_limit)
pub async fn current_status(
    state: &AppState,
    db: &mut Db,
    user_id: i32,
) -> ApiResult<Option<String>> {
    if let Some(customer) = saved_customer(db, user_id).await? {
        billing_limit(db, user_id).await?;
        return sync_customer(state, &customer).await;
    }
    // Never started a checkout: Stripe has nothing for them, so the saved status stands
    Ok(one_row(
        db,
        "SELECT MembershipStatus FROM dbo.Users WHERE Id = @P1",
        &[&user_id],
    )
    .await?
    .and_then(|r| r.get::<&str, _>(0).map(str::to_string)))
}

// The member's Stripe customer id; None until their first checkout
async fn saved_customer(db: &mut Db, user_id: i32) -> ApiResult<Option<String>> {
    let row = one_row(
        db,
        "SELECT StripeCustomerId FROM dbo.Users WHERE Id = @P1",
        &[&user_id],
    )
    .await?
    .ok_or_else(|| internal("user missing"))?;
    Ok(row.get::<&str, _>("StripeCustomerId").map(str::to_string))
}

// Stripe calls this; no member token. Bytes, not Json: the signature covers the exact bytes sent
pub async fn webhook(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> StatusCode {
    let signature = headers
        .get("stripe-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !stripe::verify_signature(
        signature,
        &body,
        &state.stripe_webhook_secret,
        Utc::now().timestamp(),
    ) {
        return StatusCode::BAD_REQUEST;
    }
    let Ok(event) = serde_json::from_slice::<Value>(&body) else {
        return StatusCode::BAD_REQUEST;
    };
    let kind = event["type"].as_str().unwrap_or("");
    let object = &event["data"]["object"];
    match kind {
        // Each of these can change whether the member has Plus. All carry the customer's id
        "checkout.session.completed"
        | "checkout.session.async_payment_succeeded"
        | "customer.subscription.created"
        | "customer.subscription.updated"
        | "customer.subscription.deleted"
        | "customer.subscription.paused"
        | "customer.subscription.resumed"
        | "invoice.paid"
        | "invoice.payment_failed" => {
            if let Some(customer) = object["customer"].as_str()
                && sync_customer(&state, customer).await.is_err()
            {
                // Not 2xx, so Stripe tries again later (the error itself was logged by internal())
                return StatusCode::INTERNAL_SERVER_ERROR;
            }
        }
        // Money taken back or at risk: no code acts on these, so a person is told
        "charge.refunded" | "charge.dispute.created" | "radar.early_fraud_warning.created" => {
            eprintln!(
                "stripe: {kind} for {} (look it up in the Dashboard)",
                object["id"]
            );
            let (subject, body) = money_notice(kind, object);
            // Waited for: if it doesn't go, not 2xx, so Stripe sends the event again later
            if let Err(e) =
                send_mail_reply_to(&state, &state.support_mail_to, None, subject.into(), body).await
            {
                eprintln!("mail error: {e}");
                return StatusCode::INTERNAL_SERVER_ERROR;
            }
        }
        _ => {}
    }
    StatusCode::OK
}

// The owner's email about a refund, a dispute or a fraud warning. `object` is a charge for a refund;
// the other two name the charge they're about
fn money_notice(kind: &str, object: &Value) -> (&'static str, String) {
    let (subject, what) = match kind {
        "charge.refunded" => (
            "Repnetic: a payment was refunded",
            "A payment was refunded.",
        ),
        "charge.dispute.created" => (
            "Repnetic: a payment is disputed, answer it in Stripe",
            "A member asked their bank for their money back. Stripe gives you until a deadline to answer; if you don't, the money and a fee are gone.",
        ),
        _ => (
            "Repnetic: Stripe thinks a payment is fraud",
            "The card's bank reported a payment as likely fraud. Refunding it now usually avoids a dispute and its fee.",
        ),
    };
    let charge = object["charge"]
        .as_str()
        .or(object["id"].as_str())
        .unwrap_or("");
    let body = format!(
        "{what}\n\nLook at it here:\nhttps://dashboard.stripe.com/payments/{charge}\n\nThe member keeps Plus until their subscription is cancelled in Stripe."
    );
    (subject, body)
}

// Reads the customer's subscriptions from Stripe and saves the one that matters.
// It reads Stripe's current state rather than trusting the event, so an event that
// arrives twice or out of order still leaves the right answer in the database. Returns the status saved
async fn sync_customer(state: &AppState, customer: &str) -> ApiResult<Option<String>> {
    let subs = subscriptions(state, customer).await?;
    let (status, ends) = best_subscription(&subs, plus_product(state).await?);
    let mut db = connect(state).await.map_err(internal)?;
    db.execute(
        "UPDATE dbo.Users SET MembershipStatus = @P1, MembershipEndsAt = @P2 WHERE StripeCustomerId = @P3",
        &[&status, &ends, &customer],
    )
    .await
    .map_err(internal)?;
    Ok(status.map(str::to_string))
}

// Every one of the customer's subscriptions, ended ones too, newest first. All pages: a live one
// behind a run of abandoned or ended ones must still be found
async fn subscriptions(state: &AppState, customer: &str) -> ApiResult<Vec<Value>> {
    let mut subs: Vec<Value> = Vec::new();
    loop {
        let after = subs
            .last()
            .and_then(|s| s["id"].as_str())
            .map(str::to_string);
        let mut query = vec![("customer", customer), ("status", "all"), ("limit", "100")];
        if let Some(id) = &after {
            query.push(("starting_after", id));
        }
        let page = stripe::get(state, "subscriptions", &query).await?;
        let data = page["data"].as_array().cloned().unwrap_or_default();
        // An empty page ends it too, or a has_more with nothing in it would ask for page 1 forever
        let done = page["has_more"] != true || data.is_empty();
        subs.extend(data);
        if done {
            return Ok(subs);
        }
    }
}

// The Plus price, as Stripe has it. Asked of Stripe once, then kept until a restart: STRIPE_PRICE_ID
// only changes with one
async fn plus_price(state: &AppState) -> ApiResult<&'static Value> {
    static PRICE: OnceCell<Value> = OnceCell::const_new();
    PRICE
        .get_or_try_init(|| async {
            stripe::get(state, &format!("prices/{}", state.stripe_price_id), &[]).await
        })
        .await
}

// The same Plus, paid once a year: STRIPE_YEARLY_PRICE_ID, once it's set and Stripe has answered. A
// wrong one is only logged and not offered, so monthly still sells. It must be a price of the Plus
// product, or whoever paid it would get nothing
async fn yearly_price(state: &AppState) -> Option<&'static Value> {
    static PRICE: OnceCell<Value> = OnceCell::const_new();
    static FAILED: Mutex<Option<Instant>> = Mutex::new(None);
    let id = state.stripe_yearly_price_id.as_ref()?;
    ask_now_and_then(&PRICE, &FAILED, async || {
        let price = stripe::get(state, &format!("prices/{id}"), &[])
            .await
            .ok()?;
        let fits = price["recurring"]["interval"] == "year"
            && price["recurring"]["interval_count"] == 1
            && price["product"] == plus_product(state).await.ok()?;
        if !fits {
            eprintln!(
                "STRIPE_YEARLY_PRICE_ID isn't a yearly price of the Plus product: not offered"
            );
        }
        fits.then_some(price)
    })
    .await
}

// What `ask` answers, kept for good. A None is kept for 5 minutes: the home page asks for each visitor,
// and a wrong id would otherwise be a call to Stripe every time
async fn ask_now_and_then<'a>(
    kept: &'a OnceCell<Value>,
    failed: &Mutex<Option<Instant>>,
    ask: impl AsyncFnOnce() -> Option<Value>,
) -> Option<&'a Value> {
    let failed = || failed.lock().unwrap_or_else(PoisonError::into_inner);
    // Looked at inside, as those that asked at the same moment wait here for the first one's answer
    kept.get_or_try_init(async || {
        if failed().is_some_and(|at| at.elapsed() < Duration::from_secs(5 * 60)) {
            return Err(());
        }
        let answer = ask().await;
        *failed() = answer.is_none().then(Instant::now);
        answer.ok_or(())
    })
    .await
    .ok()
}

// The Plus product: the one STRIPE_PRICE_ID is a price of. Any of its prices gives Plus, so members on
// an older price keep it after a price change; a subscription to anything else on this Stripe account
// (or switched to in the Customer Portal) doesn't
async fn plus_product(state: &AppState) -> ApiResult<&'static str> {
    plus_price(state).await?["product"]
        .as_str()
        .ok_or_else(|| internal("STRIPE_PRICE_ID's price has no product"))
}

// What Plus costs and how often, for the upgrade pop-up to show before the member pays. From Stripe,
// so it can't drift from what Checkout charges. No login: the website's home page shows it to visitors,
// who can't make it call Stripe much, as plus_price asks once, one request at a time until it answers
pub async fn get_price(State(state): State<Arc<AppState>>) -> ApiResult<Json<PlusPrice>> {
    let monthly = price_of(plus_price(&state).await?)
        .ok_or_else(|| internal("STRIPE_PRICE_ID isn't a recurring price with a fixed amount"))?;
    let yearly = yearly_price(&state).await.and_then(price_of).map(Box::new);
    Ok(Json(PlusPrice { yearly, ..monthly }))
}

// None of these is missing on a recurring price with a fixed amount, which is what Plus is sold at
fn price_of(price: &Value) -> Option<PlusPrice> {
    let recurring = &price["recurring"];
    Some(PlusPrice {
        amount: price["unit_amount"].as_i64()?,
        currency: price["currency"].as_str()?.to_string(),
        interval: recurring["interval"].as_str()?.to_string(),
        interval_count: recurring["interval_count"].as_i64()?,
        yearly: None,
    })
}

// The subscription that decides Plus, as its status and the end of its paid period. Only those to
// `product` (plus_product) count. One that gives Plus wins; then one still open that can still bill
// (unpaid, incomplete, paused: can_join refuses it), so joining again or leaving waits on it; otherwise
// the newest (Stripe lists newest first)
fn best_subscription<'a>(
    subs: &'a [Value],
    product: &str,
) -> (Option<&'a str>, Option<NaiveDateTime>) {
    let mut plus = subs.iter().filter(|s| {
        s["items"]["data"]
            .as_array()
            .is_some_and(|items| items.iter().any(|i| i["price"]["product"] == product))
    });
    let best = plus
        .clone()
        .find(|s| {
            s["status"]
                .as_str()
                .is_some_and(|st| PLUS_STATUSES.contains(&st))
        })
        .or_else(|| plus.clone().find(|s| !can_join(s["status"].as_str())))
        .or_else(|| plus.next());
    let status = best.and_then(|s| s["status"].as_str());
    // On current API versions the billing period lives on each subscription item
    let ends = best
        .and_then(|s| s["items"]["data"][0]["current_period_end"].as_i64())
        .and_then(|t| DateTime::from_timestamp(t, 0))
        .map(|t| t.naive_utc());
    (status, ends)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sub_to(product: &str, status: &str, end: i64) -> Value {
        serde_json::json!({ "status": status, "items": { "data": [
            { "current_period_end": end, "price": { "id": "price_any", "product": product } }
        ] } })
    }

    #[test]
    fn a_subscription_that_gives_plus_wins() {
        let sub = |status: &str, end: i64| sub_to("prod_plus", status, end);
        // Newest first: a newer cancelled one must not hide an older one that still gives Plus
        let subs = [
            sub("canceled", 1_800_000_000),
            sub("past_due", 1_790_000_000),
        ];
        let (status, ends) = best_subscription(&subs, "prod_plus");
        assert_eq!(status, Some("past_due"));
        assert_eq!(ends.map(|t| t.and_utc().timestamp()), Some(1_790_000_000));
        // Unpaid gives no Plus but can still bill, so joining again and leaving both wait on it
        let unpaid = [sub("canceled", 1_800_000_000), sub("unpaid", 1_790_000_000)];
        let status = best_subscription(&unpaid, "prod_plus").0;
        assert_eq!(status, Some("unpaid"));
        assert!(!can_join(status), "checkout and leaving are refused");
        assert_eq!(
            best_subscription(&[sub("canceled", 1)], "prod_plus").0,
            Some("canceled"),
            "none gives Plus: the newest"
        );
        assert_eq!(
            best_subscription(&[], "prod_plus"),
            (None, None),
            "never joined"
        );
    }

    #[tokio::test]
    async fn a_price_that_fails_is_asked_for_again_only_after_a_while() {
        let (kept, failed) = (OnceCell::new(), Mutex::new(None));
        let asked = std::sync::atomic::AtomicU32::new(0);
        let count = || asked.load(std::sync::atomic::Ordering::Relaxed);
        let ask = async |answer: Option<Value>| {
            ask_now_and_then(&kept, &failed, async || {
                asked.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                tokio::task::yield_now().await; // as a call to Stripe lets the others in
                answer
            })
            .await
        };
        // Visitors at the same moment, then one more
        let (a, b, c) = tokio::join!(ask(None), ask(None), ask(None));
        assert_eq!((a, b, c), (None, None, None));
        assert_eq!(ask(Some("too soon".into())).await, None);
        assert_eq!(count(), 1, "one call for all of them");
        // 5 minutes later it's put right
        *failed.lock().unwrap() = Instant::now().checked_sub(Duration::from_secs(5 * 60));
        assert_eq!(ask(Some("a price".into())).await, Some(&"a price".into()));
        assert_eq!(ask(None).await, Some(&"a price".into()), "kept for good");
        assert_eq!(count(), 2);
    }

    #[test]
    fn a_dispute_email_links_the_payment_not_the_dispute() {
        let dispute = serde_json::json!({ "id": "dp_1", "charge": "ch_1" });
        let (subject, body) = money_notice("charge.dispute.created", &dispute);
        assert!(subject.contains("disputed"));
        assert!(body.contains("/payments/ch_1"), "{body}");
        let refund = money_notice("charge.refunded", &serde_json::json!({ "id": "ch_2" }));
        assert!(refund.1.contains("/payments/ch_2"), "{}", refund.1);
    }

    #[test]
    fn only_a_subscription_to_the_plus_product_counts() {
        let other = sub_to("prod_other", "active", 1_800_000_000);
        assert_eq!(
            best_subscription(std::slice::from_ref(&other), "prod_plus"),
            (None, None),
            "something else on the account gives no Plus"
        );
        let subs = [other, sub_to("prod_plus", "canceled", 1_700_000_000)];
        assert_eq!(
            best_subscription(&subs, "prod_plus").0,
            Some("canceled"),
            "and doesn't hide the Plus one"
        );
    }

    #[test]
    fn only_members_without_a_live_subscription_can_join() {
        assert!(can_join(None), "never joined");
        assert!(can_join(Some("canceled")), "cancelled and ended");
        assert!(
            can_join(Some("incomplete_expired")),
            "first payment never went through"
        );
        for status in [
            "active",
            "trialing",
            "past_due",
            "unpaid",
            "paused",
            "incomplete",
        ] {
            assert!(!can_join(Some(status)), "{status} is managed in the portal");
        }
    }
}
