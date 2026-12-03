use axum::http::StatusCode;
use serde_json::Value;
use sqlx::{PgPool, Postgres, Transaction};
use uuid::Uuid;

use crate::error::{ApiError, ApiResult};

pub const LIMIT: i64 = 10;

pub enum Reservation {
    New(TurnLease),
    Replay { answer: String, done: Value },
}

#[derive(sqlx::FromRow)]
struct SavedTurn {
    request_hash: Vec<u8>,
    busy: bool,
    answer: Option<String>,
    completion: Option<Value>,
}

pub async fn remaining(pool: &PgPool, user_id: Uuid, conversation_id: Uuid) -> ApiResult<i64> {
    let used = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM membership_chat_turns
         WHERE user_id=$1 AND conversation_id=$2 AND completion IS NOT NULL",
    )
    .bind(user_id)
    .bind(conversation_id)
    .fetch_one(pool)
    .await?;
    Ok((LIMIT - used).max(0))
}

pub async fn reserve(
    pool: &PgPool,
    tx: &mut Transaction<'_, Postgres>,
    user_id: Uuid,
    conversation_id: Uuid,
    turn_id: Uuid,
    request_hash: &[u8],
) -> ApiResult<Reservation> {
    let saved = sqlx::query_as::<_, SavedTurn>(
        "SELECT request_hash, coalesce(leased_until > now(), false) AS busy, answer, completion
         FROM membership_chat_turns WHERE user_id=$1 AND conversation_id=$2 AND turn_id=$3",
    )
    .bind(user_id)
    .bind(conversation_id)
    .bind(turn_id)
    .fetch_optional(&mut **tx)
    .await?;
    if let Some(saved) = saved {
        if saved.request_hash != request_hash {
            return Err(ApiError::conflict(
                "CHAT_TURN_CONFLICT",
                "This message ID was already used with different content.",
            ));
        }
        if let (Some(answer), Some(done)) = (saved.answer, saved.completion) {
            return Ok(Reservation::Replay { answer, done });
        }
        if saved.busy {
            return Err(ApiError::conflict(
                "CHAT_TURN_PENDING",
                "This message is still being processed.",
            ));
        }
    }
    let used = sqlx::query_scalar::<_, i64>(
        "SELECT count(*) FROM membership_chat_turns WHERE user_id=$1 AND conversation_id=$2
         AND (completion IS NOT NULL OR leased_until > clock_timestamp())",
    )
    .bind(user_id)
    .bind(conversation_id)
    .fetch_one(&mut **tx)
    .await?;
    if used >= LIMIT {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "FREE_CHAT_LIMIT",
            "Start a new chat or open membership to continue this conversation.",
        ));
    }
    let lease_id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO membership_chat_turns
         (user_id,conversation_id,turn_id,request_hash,lease_id,leased_until)
         VALUES ($1,$2,$3,$4,$5,clock_timestamp() + interval '4 minutes')
         ON CONFLICT (user_id,conversation_id,turn_id) DO UPDATE
         SET lease_id=EXCLUDED.lease_id, leased_until=EXCLUDED.leased_until",
    )
    .bind(user_id)
    .bind(conversation_id)
    .bind(turn_id)
    .bind(request_hash)
    .bind(lease_id)
    .execute(&mut **tx)
    .await?;
    Ok(Reservation::New(TurnLease {
        pool: pool.clone(),
        user_id,
        conversation_id,
        turn_id,
        lease_id,
        completed: false,
    }))
}

pub struct TurnLease {
    pool: PgPool,
    user_id: Uuid,
    conversation_id: Uuid,
    turn_id: Uuid,
    lease_id: Uuid,
    completed: bool,
}

impl TurnLease {
    pub async fn complete(&mut self, answer: &str, done: &Value) -> ApiResult<()> {
        let mut tx = self.pool.begin().await?;
        super::lock_account(&mut tx, self.user_id).await?;
        let saved = sqlx::query(
            "UPDATE membership_chat_turns SET answer=$5, completion=$6, lease_id=NULL, leased_until=NULL
             WHERE user_id=$1 AND conversation_id=$2 AND turn_id=$3 AND lease_id=$4
             AND leased_until > clock_timestamp()",
        )
        .bind(self.user_id)
        .bind(self.conversation_id)
        .bind(self.turn_id)
        .bind(self.lease_id)
        .bind(answer)
        .bind(done)
        .execute(&mut *tx)
        .await?;
        if saved.rows_affected() != 1 {
            return Err(ApiError::conflict(
                "CHAT_TURN_PENDING",
                "This message can be retried.",
            ));
        }
        tx.commit().await?;
        self.completed = true;
        Ok(())
    }
}

impl Drop for TurnLease {
    fn drop(&mut self) {
        if self.completed {
            return;
        }
        let pool = self.pool.clone();
        let (user_id, conversation_id, turn_id, lease_id) = (
            self.user_id,
            self.conversation_id,
            self.turn_id,
            self.lease_id,
        );
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move {
                let _ = sqlx::query(
                    "DELETE FROM membership_chat_turns
                     WHERE user_id=$1 AND conversation_id=$2 AND turn_id=$3 AND lease_id=$4",
                )
                .bind(user_id)
                .bind(conversation_id)
                .bind(turn_id)
                .bind(lease_id)
                .execute(&pool)
                .await;
            });
        }
    }
}
