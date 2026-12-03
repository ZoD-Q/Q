use std::{sync::Arc, time::Duration};

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use chrono::{DateTime, Utc};
use futures_util::{StreamExt, stream};
use serde::{Deserialize, Serialize};
use sqlx::{Executor, PgPool, Postgres};
use uuid::Uuid;

use super::{
    Membership,
    alipay::{Access, Alipay, identifier},
    entitlement, lock_account,
};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
    identity::Authenticated,
    validation::ApiJson,
};

#[derive(sqlx::FromRow)]
struct Order {
    id: Uuid,
    sku_id: String,
    callback_url: Option<String>,
    amount_minor: i32,
    plan_id: String,
    state: String,
    checkout_expires_at: Option<DateTime<Utc>>,
    purchase_url: Option<String>,
    purchase_qr_code: Option<String>,
}

impl Order {
    fn view(self, can_purchase: bool) -> OrderStatus {
        let can_open = can_purchase
            && self.state == "pending"
            && self
                .checkout_expires_at
                .is_some_and(|expires| expires > Utc::now());
        OrderStatus {
            id: self.id,
            sku_id: self.sku_id,
            state: self.state,
            amount_minor: self.amount_minor,
            plan_id: self.plan_id,
            checkout_expires_at: self.checkout_expires_at,
            purchase_url: self.purchase_url.filter(|_| can_open),
            purchase_qr_code: self.purchase_qr_code.filter(|_| can_open),
        }
    }
}

#[derive(Serialize)]
pub(super) struct OrderStatus {
    id: Uuid,
    sku_id: String,
    state: String,
    amount_minor: i32,
    plan_id: String,
    checkout_expires_at: Option<DateTime<Utc>>,
    purchase_url: Option<String>,
    purchase_qr_code: Option<String>,
}

pub(super) fn unavailable() -> ApiError {
    ApiError::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "MEMBERSHIP_CHECKOUT_UNAVAILABLE",
        "Membership checkout or access verification is temporarily unavailable.",
    )
}

fn not_found() -> ApiError {
    ApiError::new(
        StatusCode::NOT_FOUND,
        "MEMBERSHIP_ORDER_NOT_FOUND",
        "This membership checkout was not found.",
    )
}

#[derive(Default, sqlx::FromRow)]
pub(super) struct Snapshot {
    pub can_purchase: bool,
}

pub(super) async fn snapshot<'data>(
    db: impl Executor<'data, Database = Postgres>,
    gateway: &Alipay,
    user_id: Uuid,
) -> ApiResult<Snapshot> {
    Ok(sqlx::query_as::<_, Snapshot>(
        "SELECT can_purchase AND checked_at > now()-interval '15 seconds' AS can_purchase
         FROM membership_nowpay_entitlements WHERE user_id=$1 AND app_id=$2 AND product_id=$3",
    )
    .bind(user_id)
    .bind(&gateway.app_id)
    .bind(&gateway.product_id)
    .fetch_optional(db)
    .await?
    .unwrap_or_default())
}

async fn pending<'data>(
    db: impl Executor<'data, Database = Postgres>,
    gateway: &Alipay,
    user_id: Uuid,
) -> ApiResult<Option<Order>> {
    Ok(sqlx::query_as::<_, Order>(
        "SELECT * FROM membership_nowpay_purchases
         WHERE user_id=$1 AND app_id=$2 AND product_id=$3 AND state='pending'",
    )
    .bind(user_id)
    .bind(&gateway.app_id)
    .bind(&gateway.product_id)
    .fetch_optional(db)
    .await?)
}

pub(super) async fn pending_order(
    pool: &PgPool,
    gateway: &Alipay,
    user_id: Uuid,
    can_purchase: bool,
) -> ApiResult<Option<OrderStatus>> {
    Ok(pending(pool, gateway, user_id)
        .await?
        .map(|order| order.view(can_purchase)))
}

pub(super) async fn used_week<'data>(
    db: impl Executor<'data, Database = Postgres>,
    user_id: Uuid,
) -> ApiResult<bool> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM membership_orders WHERE user_id=$1 AND environment='production'
         AND plan_id='week' AND paid_at IS NOT NULL)
         OR EXISTS(SELECT 1 FROM membership_nowpay_entitlements WHERE user_id=$1 AND weekly_used)",
    )
    .bind(user_id)
    .fetch_one(db)
    .await?)
}

pub(super) async fn refresh_if_stale(state: &AppState, user_id: Uuid) -> ApiResult<()> {
    let Some(gateway) = state.membership.checkout() else {
        return Ok(());
    };
    let fresh: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM membership_nowpay_entitlements
          WHERE user_id=$1 AND app_id=$2 AND product_id=$3
          AND checked_at > now()-interval '15 seconds')",
    )
    .bind(user_id)
    .bind(&gateway.app_id)
    .bind(&gateway.product_id)
    .fetch_one(&state.pool)
    .await?;
    if !fresh {
        refresh(&state.pool, gateway, user_id).await?;
    }
    Ok(())
}

async fn refresh(pool: &PgPool, gateway: &Alipay, user_id: Uuid) -> ApiResult<()> {
    let checked_at = sqlx::query_scalar::<_, DateTime<Utc>>("SELECT clock_timestamp()")
        .fetch_one(pool)
        .await?;
    let access = gateway.consult(user_id).await.map_err(|reason| {
        tracing::warn!(reason, "Could not verify NowPay access");
        unavailable()
    })?;
    let (from, until, can_purchase, purchase_required) = match access {
        Access::Allow { from, until } => (Some(from), Some(until), false, false),
        Access::PurchaseRequired { enabled } => (None, None, enabled, true),
        Access::Deny => (None, None, false, false),
    };
    let weekly_used = from
        .zip(until)
        .is_some_and(|(from, until)| until - from == chrono::Duration::days(7));
    let mut tx = pool.begin().await?;
    lock_account(&mut tx, user_id).await?;
    let updated = sqlx::query(
        "INSERT INTO membership_nowpay_entitlements
           (user_id,app_id,product_id,checked_at,can_purchase,valid_from,valid_until,weekly_used)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (user_id,app_id,product_id) DO UPDATE
           SET checked_at=EXCLUDED.checked_at, can_purchase=EXCLUDED.can_purchase,
               valid_from=EXCLUDED.valid_from, valid_until=EXCLUDED.valid_until,
               weekly_used=membership_nowpay_entitlements.weekly_used OR EXCLUDED.weekly_used
         WHERE membership_nowpay_entitlements.checked_at <= EXCLUDED.checked_at",
    )
    .bind(user_id)
    .bind(&gateway.app_id)
    .bind(&gateway.product_id)
    .bind(checked_at)
    .bind(can_purchase)
    .bind(from)
    .bind(until)
    .bind(weekly_used)
    .execute(&mut *tx)
    .await?;
    if updated.rows_affected() == 1 {
        let effective = until.is_some_and(|time| time > Utc::now())
            && from.is_some_and(|time| time <= Utc::now());
        // The signed decision confirms access for this buyer and product. It does
        // not report an Alipay transaction ID or settle a particular purchase.
        sqlx::query(
            "UPDATE membership_nowpay_purchases
              SET state=CASE WHEN $5 THEN 'confirmed' ELSE 'closed' END,
                  purchase_url=NULL, purchase_qr_code=NULL
              WHERE user_id=$1 AND app_id=$2 AND product_id=$3 AND state='pending'
              AND created_at < $4
              AND ($5 OR ($6 AND checkout_expires_at+interval '1 minute' < $4
                   AND (plan_id <> 'week' OR $4 < created_at+interval '7 days')))",
        )
        .bind(user_id)
        .bind(&gateway.app_id)
        .bind(&gateway.product_id)
        .bind(checked_at)
        .bind(effective)
        .bind(purchase_required)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct CreateOrder {
    sku_id: String,
}

pub(super) async fn create(
    State(state): State<AppState>,
    auth: Authenticated,
    ApiJson(request): ApiJson<CreateOrder>,
) -> ApiResult<Json<OrderStatus>> {
    let config = &state.membership;
    let gateway = config.checkout().ok_or_else(unavailable)?;
    if !identifier(&request.sku_id, 64) {
        return Err(ApiError::validation(
            "Choose an available membership option.",
        ));
    }
    state.limit_auth(format!("membership-purchase:{}", auth.user_id), 15)?;
    refresh_if_stale(&state, auth.user_id).await?;
    let plan = if pending(&state.pool, gateway, auth.user_id).await?.is_none() {
        gateway
            .plans()
            .await
            .map_err(|reason| {
                tracing::warn!(reason, "Could not load NowPay charging options");
                unavailable()
            })?
            .into_iter()
            .find(|plan| plan.sku_id == request.sku_id)
    } else {
        None
    };
    let mut tx = state.pool.begin().await?;
    lock_account(&mut tx, auth.user_id).await?;
    if entitlement(config, &mut *tx, auth.user_id).await?.is_some() {
        return Err(ApiError::conflict(
            "MEMBERSHIP_ALREADY_ACTIVE",
            "The membership is already active.",
        ));
    }
    let access = snapshot(&mut *tx, gateway, auth.user_id).await?;
    if !access.can_purchase {
        return Err(unavailable());
    }
    let order = if let Some(existing) = pending(&mut *tx, gateway, auth.user_id).await? {
        if existing.sku_id != request.sku_id {
            return Err(ApiError::conflict(
                "MEMBERSHIP_ORDER_PENDING",
                "Complete the existing membership checkout first.",
            ));
        }
        existing
    } else {
        let plan = plan.ok_or_else(|| {
            ApiError::conflict(
                "MEMBERSHIP_PLAN_UNAVAILABLE",
                "Refresh the membership options and choose an available option.",
            )
        })?;
        if plan.id == "week" && used_week(&mut *tx, auth.user_id).await? {
            return Err(ApiError::conflict(
                "MEMBERSHIP_TRIAL_USED",
                "The one-week offer has already been used on this account.",
            ));
        }
        sqlx::query_as::<_, Order>(
            "INSERT INTO membership_nowpay_purchases
             (id,user_id,app_id,product_id,sku_id,callback_url,plan_id,amount_minor,next_check_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,clock_timestamp()+interval '15 seconds')
             RETURNING *",
        )
        .bind(Uuid::new_v4())
        .bind(auth.user_id)
        .bind(&gateway.app_id)
        .bind(&gateway.product_id)
        .bind(&plan.sku_id)
        .bind(gateway.callback_url.as_ref().map(|url| url.as_str()))
        .bind(plan.id)
        .bind(plan.amount_minor)
        .fetch_one(&mut *tx)
        .await?
    };
    tx.commit().await?;
    if order.checkout_expires_at.is_some() {
        return Ok(Json(order.view(true)));
    }
    let link = gateway
        .purchase(
            order.id,
            auth.user_id,
            &order.sku_id,
            order.callback_url.as_deref(),
        )
        .await
        .map_err(|reason| {
            tracing::warn!(reason, "NowPay checkout link needs confirmation");
            unavailable()
        })?;
    let Some(link) = link else {
        sqlx::query(
            "UPDATE membership_nowpay_purchases SET state='closed'
              WHERE id=$1 AND state='pending' AND purchase_url IS NULL",
        )
        .bind(order.id)
        .execute(&state.pool)
        .await?;
        return Err(unavailable());
    };
    let mut tx = state.pool.begin().await?;
    lock_account(&mut tx, auth.user_id).await?;
    sqlx::query(
        "UPDATE membership_nowpay_purchases
         SET purchase_url=$2, purchase_qr_code=$3, checkout_expires_at=$4
         WHERE id=$1 AND state='pending' AND checkout_expires_at IS NULL",
    )
    .bind(order.id)
    .bind(link.url)
    .bind(link.qr_code)
    .bind(link.expires_at)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    detail(State(state), auth, Path(order.id)).await
}

pub(super) async fn detail(
    State(state): State<AppState>,
    auth: Authenticated,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<OrderStatus>> {
    let gateway = state.membership.checkout().ok_or_else(unavailable)?;
    let order = sqlx::query_as::<_, Order>(
        "SELECT * FROM membership_nowpay_purchases
         WHERE id=$1 AND user_id=$2 AND app_id=$3 AND product_id=$4",
    )
    .bind(id)
    .bind(auth.user_id)
    .bind(&gateway.app_id)
    .bind(&gateway.product_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(not_found)?;
    let access = snapshot(&state.pool, gateway, auth.user_id).await?;
    Ok(Json(order.view(access.can_purchase)))
}

pub(super) async fn reconcile(pool: PgPool, config: Arc<Membership>) {
    let Some(gateway) = config.checkout() else {
        return;
    };
    let mut tick = tokio::time::interval(Duration::from_secs(5));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tick.tick().await;
        let buyers = sqlx::query_scalar::<_, Uuid>(
            "UPDATE membership_nowpay_purchases SET next_check_at=now()+interval '30 seconds'
             WHERE id IN (SELECT id FROM membership_nowpay_purchases
               WHERE app_id=$1 AND product_id=$2 AND state='pending' AND next_check_at <= now()
               ORDER BY next_check_at LIMIT 8 FOR UPDATE SKIP LOCKED)
             RETURNING user_id",
        )
        .bind(&gateway.app_id)
        .bind(&gateway.product_id)
        .fetch_all(&pool)
        .await;
        let Ok(buyers) = buyers else {
            tracing::warn!("Could not load pending NowPay checkouts");
            continue;
        };
        stream::iter(buyers)
            .for_each_concurrent(4, |buyer| {
                let pool = &pool;
                async move {
                    if let Err(error) = refresh(pool, gateway, buyer).await {
                        tracing::warn!(
                            code = error.code,
                            "NowPay checkout status will be checked again"
                        );
                    }
                }
            })
            .await;
    }
}
