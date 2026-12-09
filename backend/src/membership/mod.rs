mod alipay;
mod orders;
#[cfg(test)]
mod tests;
pub mod trial;

use std::{env, sync::Arc};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, FromRequestParts, Query, Request, State},
    http::StatusCode,
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{Executor, PgPool, Postgres, Transaction};
use tokio::task::JoinHandle;
use uuid::Uuid;

use crate::{
    AppState,
    error::{ApiError, ApiResult},
    identity::Authenticated,
};
use alipay::Alipay;

#[derive(Clone, Serialize)]
struct Plan {
    id: &'static str,
    sku_id: String,
    display_name: String,
    amount_minor: i32,
    duration_months: i32,
    duration_days: i32,
}

#[derive(Default)]
pub struct Membership {
    pub enabled: bool,
    gateway: Option<Alipay>,
}

impl Membership {
    pub fn from_env() -> Result<Self, &'static str> {
        let enabled = match env::var("Q_MEMBERSHIP_ENABLED").as_deref() {
            Ok("true" | "1") => true,
            Ok("false" | "0") | Err(_) => false,
            _ => return Err("Q_MEMBERSHIP_ENABLED must be true or false"),
        };
        let gateway = if enabled { Alipay::from_env()? } else { None };
        Ok(Self { enabled, gateway })
    }

    fn checkout(&self) -> Option<&Alipay> {
        self.gateway.as_ref().filter(|_| self.enabled)
    }

    pub fn spawn(self: Arc<Self>, pool: PgPool) -> Option<JoinHandle<()>> {
        self.checkout()?;
        Some(tokio::spawn(
            async move { orders::reconcile(pool, self).await },
        ))
    }
}

pub fn required() -> ApiError {
    ApiError::new(
        StatusCode::FORBIDDEN,
        "MEMBERSHIP_REQUIRED",
        "Open Q membership to use this feature.",
    )
}

pub async fn require_access<'data>(
    config: &Membership,
    db: impl Executor<'data, Database = Postgres>,
    user_id: Uuid,
) -> ApiResult<()> {
    if config.enabled && entitlement(config, db, user_id).await?.is_none() {
        return Err(required());
    }
    Ok(())
}

async fn entitlement<'data>(
    config: &Membership,
    db: impl Executor<'data, Database = Postgres>,
    user_id: Uuid,
) -> ApiResult<Option<DateTime<Utc>>> {
    let gateway = config.checkout();
    Ok(sqlx::query_scalar::<_, Option<DateTime<Utc>>>(
        "SELECT max(expires) FROM (
           SELECT valid_until AS expires FROM membership_nowpay_entitlements
             WHERE user_id=$1 AND app_id=$2 AND product_id=$3
               AND checked_at > now()-interval '15 seconds'
               AND valid_from <= now() AND valid_until > now()
           UNION ALL
           SELECT expires_at FROM membership_orders WHERE user_id=$1
             AND environment='production' AND state='paid' AND expires_at > now()
         ) AS membership_access",
    )
    .bind(user_id)
    .bind(gateway.map(|gateway| gateway.app_id.as_str()))
    .bind(gateway.map(|gateway| gateway.product_id.as_str()))
    .fetch_one(db)
    .await?)
}

pub async fn refresh_access(state: &AppState, user_id: Uuid) -> ApiResult<()> {
    orders::refresh_if_stale(state, user_id).await
}

async fn lock_account(tx: &mut Transaction<'_, Postgres>, user_id: Uuid) -> ApiResult<()> {
    let exists = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM identities WHERE id=$1 AND status='active' FOR UPDATE",
    )
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?;
    exists.map(|_| ()).ok_or_else(ApiError::unauthorized)
}

#[derive(Deserialize)]
struct StatusQuery {
    conversation_id: Option<Uuid>,
}

#[derive(Serialize)]
struct MemberStatus {
    enabled: bool,
    active: bool,
    expires_at: Option<DateTime<Utc>>,
    plans: Vec<Plan>,
    weekly_available: bool,
    checkout_available: bool,
    free_turn_limit: i64,
    remaining_free_turns: Option<i64>,
    pending_order: Option<orders::OrderStatus>,
}

async fn status(
    State(state): State<AppState>,
    auth: Authenticated,
    Query(query): Query<StatusQuery>,
) -> ApiResult<Json<MemberStatus>> {
    let config = &state.membership;
    state.limit_auth(format!("membership-status:{}", auth.user_id), 45)?;
    let refresh = refresh_access(&state, auth.user_id).await;
    let expires = if config.enabled {
        entitlement(config, &state.pool, auth.user_id).await?
    } else {
        None
    };
    let active = expires.is_some();
    if !active {
        refresh?;
    }
    let remaining = if config.enabled && !active {
        Some(match query.conversation_id {
            Some(id) => trial::remaining(&state.pool, auth.user_id, id).await?,
            None => trial::LIMIT,
        })
    } else {
        None
    };
    let (plans, pending_order, weekly_available, checkout_available) = if let Some(gateway) =
        config.checkout().filter(|_| !active)
    {
        let access = orders::snapshot(&state.pool, gateway, auth.user_id).await?;
        let pending =
            orders::pending_order(&state.pool, gateway, auth.user_id, access.can_purchase).await?;
        let plans = if access.can_purchase && pending.is_none() {
            gateway.plans().await.unwrap_or_else(|reason| {
                tracing::warn!(reason, "Could not load NowPay charging options");
                vec![]
            })
        } else {
            vec![]
        };
        let weekly = !orders::used_week(&state.pool, auth.user_id).await?;
        let available = access.can_purchase && (pending.is_some() || !plans.is_empty());
        (plans, pending, weekly, available)
    } else {
        (vec![], None, false, false)
    };
    Ok(Json(MemberStatus {
        enabled: config.enabled,
        active,
        expires_at: expires,
        plans,
        weekly_available,
        checkout_available,
        free_turn_limit: trial::LIMIT,
        remaining_free_turns: remaining,
        pending_order,
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/v1/membership", get(status))
        .route("/v1/membership/orders", post(orders::create))
        .route("/v1/membership/orders/{id}", get(orders::detail))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(middleware::from_fn(crate::private_response))
}

pub fn protect(router: Router<AppState>, state: &AppState) -> Router<AppState> {
    router.route_layer(middleware::from_fn_with_state(
        state.clone(),
        require_member,
    ))
}

async fn require_member(
    State(state): State<AppState>,
    request: Request,
    next: Next,
) -> ApiResult<Response> {
    if !state.membership.enabled
        || matches!(
            request.uri().path(),
            "/oauth/client-metadata.json" | "/oauth/complete" | "/v1/plugins/oauth/callback"
        )
    {
        return Ok(next.run(request).await);
    }
    let (mut parts, body) = request.into_parts();
    let auth = Authenticated::from_request_parts(&mut parts, &state).await?;
    let refresh = refresh_access(&state, auth.user_id).await;
    if let Err(error) = require_access(&state.membership, &state.pool, auth.user_id).await {
        refresh?;
        return Err(error);
    }
    parts.extensions.insert(auth);
    Ok(next.run(Request::from_parts(parts, body)).await)
}

pub async fn reserve_chat(
    state: &AppState,
    user_id: Uuid,
    is_basic: bool,
    identifiers: Option<(Uuid, Uuid)>,
    digest: &[u8],
) -> ApiResult<Option<trial::Reservation>> {
    if !state.membership.enabled {
        return Ok(None);
    }
    let refresh = refresh_access(state, user_id).await;
    let mut tx = state.pool.begin().await?;
    lock_account(&mut tx, user_id).await?;
    if entitlement(&state.membership, &mut *tx, user_id)
        .await?
        .is_some()
    {
        tx.commit().await?;
        return Ok(None);
    }
    if !is_basic {
        refresh?;
        return Err(required());
    }
    let (conversation_id, turn_id) = identifiers
        .filter(|(a, b)| !a.is_nil() && !b.is_nil())
        .ok_or_else(|| {
            ApiError::new(
                StatusCode::FORBIDDEN,
                "MEMBERSHIP_CLIENT_UPDATE_REQUIRED",
                "Update Q to send messages with the free conversation limit.",
            )
        })?;
    let reservation = trial::reserve(
        &state.pool,
        &mut tx,
        user_id,
        conversation_id,
        turn_id,
        digest,
    )
    .await?;
    tx.commit().await?;
    Ok(Some(reservation))
}
