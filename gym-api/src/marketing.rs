// Marketing emails: who said yes, and who said stop. The emails themselves are sent by hand, to the
// addresses Admin > Overview lists. Only members who ticked the box at sign-up or turned them on in
// Account are on the list to email
use std::{collections::HashSet, net::SocketAddr};

use axum::{
    Json,
    extract::ConnectInfo,
    http::{HeaderMap, StatusCode},
};
use chrono::NaiveDateTime;
use tiberius::Row;

use crate::extractors::{AdminUser, AuthUser};
use crate::models::{MarketingAddress, MarketingChoice, MarketingList, Unsubscribe};
use crate::passwords::{fits, valid_email};
use crate::state::{
    ApiResult, Conn, Db, all_rows, allow, bad_request, client_ip, col, internal, one_row,
};
use crate::text::t;

pub async fn put_marketing(
    AuthUser(user_id, mut db): AuthUser,
    Json(choice): Json<MarketingChoice>,
) -> ApiResult<StatusCode> {
    if choice.on {
        // Already on: keeps the time they first said yes
        db.execute(
            "UPDATE dbo.Users SET MarketingOptInAt = SYSUTCDATETIME()
             WHERE Id = @P1 AND MarketingOptInAt IS NULL",
            &[&user_id],
        )
        .await
        .map_err(internal)?;
    } else {
        let row = one_row(
            &mut db,
            "SELECT Email FROM dbo.Users WHERE Id = @P1",
            &[&user_id],
        )
        .await?
        .ok_or_else(|| internal("user missing"))?;
        stop(&mut db, col(&row, "Email")?).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

// The website's /unsubscribe page, linked at the bottom of every marketing email. It asks for nothing
// but the address, as the law wants, and answers the same for any, so it can't reveal who's a member
pub async fn unsubscribe(
    Conn(mut db): Conn,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(u): Json<Unsubscribe>,
) -> ApiResult<StatusCode> {
    let email = u.email.trim().to_lowercase();
    if !valid_email(&email) || !fits(&email, 256) {
        return Err(bad_request(t("account.badEmail")));
    }
    // 20 from one IP, then 1 a minute, so nobody fills the admins' list with made-up addresses
    let ip = client_ip(peer.ip(), &headers);
    if !allow(&mut db, &format!("unsubscribe:{ip}"), 60, 20).await? {
        return Err((StatusCode::TOO_MANY_REQUESTS, t("shared.tries").into()));
    }
    stop(&mut db, &email).await?;
    Ok(StatusCode::NO_CONTENT)
}

// On record first: if the second fails they're still on the list not to email, which wins
async fn stop(db: &mut Db, email: &str) -> ApiResult<()> {
    db.execute(
        "MERGE dbo.MarketingOptOuts WITH (HOLDLOCK) AS o
         USING (SELECT @P1 AS Email) AS s ON o.Email = s.Email
         WHEN MATCHED THEN UPDATE SET OptedOutAt = SYSUTCDATETIME()
         WHEN NOT MATCHED THEN INSERT (Email, OptedOutAt) VALUES (@P1, SYSUTCDATETIME());",
        &[&email],
    )
    .await
    .map_err(internal)?;
    db.execute(
        "UPDATE dbo.Users SET MarketingOptInAt = NULL WHERE Email = @P1",
        &[&email],
    )
    .await
    .map_err(internal)?;
    Ok(())
}

pub async fn list_marketing(AdminUser(_, mut db): AdminUser) -> ApiResult<Json<MarketingList>> {
    let address = |row: &Row| -> ApiResult<MarketingAddress> {
        Ok(MarketingAddress {
            email: col::<&str>(row, "Email")?.to_string(),
            at: col::<NaiveDateTime>(row, "At")?.and_utc(),
        })
    };
    // Only an address its owner confirmed: anyone can sign up with someone else's and tick the box.
    // A later stop wins, such as one from an address the member has since moved to
    let rows = all_rows(
        &mut db,
        "SELECT u.Email, u.MarketingOptInAt AS At FROM dbo.Users u
         WHERE u.MarketingOptInAt IS NOT NULL AND u.EmailVerified = 1 AND u.Active = 1
           AND NOT EXISTS (SELECT 1 FROM dbo.MarketingOptOuts o
                           WHERE o.Email = u.Email AND o.OptedOutAt >= u.MarketingOptInAt)
         ORDER BY u.MarketingOptInAt DESC",
        &[],
    )
    .await?;
    let opted_in = rows.iter().map(address).collect::<ApiResult<Vec<_>>>()?;
    let rows = all_rows(
        &mut db,
        "SELECT Email, OptedOutAt AS At FROM dbo.MarketingOptOuts ORDER BY OptedOutAt DESC",
        &[],
    )
    .await?;
    let mut opted_out = rows.iter().map(address).collect::<ApiResult<Vec<_>>>()?;
    // Someone who said yes again since is only on the first list
    let again: HashSet<&str> = opted_in.iter().map(|a| a.email.as_str()).collect();
    opted_out.retain(|a| !again.contains(a.email.as_str()));
    Ok(Json(MarketingList {
        opted_in,
        opted_out,
    }))
}
