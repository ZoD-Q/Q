use super::*;
use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;

struct Fixture {
    state: AppState,
    admin: PgPool,
    schema: String,
}

impl Fixture {
    async fn new() -> Self {
        let url =
            env::var("TEST_DATABASE_URL").expect("Use the dedicated PostgreSQL test database");
        let admin = PgPool::connect(&url).await.unwrap();
        let schema = format!("q_member_test_{}", Uuid::new_v4().simple());
        sqlx::query(&format!("CREATE SCHEMA {schema}"))
            .execute(&admin)
            .await
            .unwrap();
        let search_path = format!("SET search_path TO {schema}");
        let pool = PgPoolOptions::new()
            .after_connect(move |connection, _| {
                let search_path = search_path.clone();
                Box::pin(async move {
                    sqlx::query(&search_path).execute(connection).await?;
                    Ok(())
                })
            })
            .connect(&url)
            .await
            .unwrap();
        sqlx::migrate!().run(&pool).await.unwrap();
        let mut state = AppState::new(pool).await.unwrap();
        state.membership = Arc::new(Membership {
            enabled: true,
            ..Membership::default()
        });
        Self {
            state,
            admin,
            schema,
        }
    }

    async fn request(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        mime: &str,
        body: String,
    ) -> (StatusCode, String) {
        let mut request = Request::builder()
            .method(method)
            .uri(path)
            .header("content-type", mime);
        if let Some(token) = token {
            request = request.header("authorization", format!("Bearer {token}"));
        }
        let response = crate::app(self.state.clone(), vec![])
            .oneshot(request.body(Body::from(body)).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let contents = to_bytes(response.into_body(), 256 * 1024).await.unwrap();
        (status, String::from_utf8(contents.to_vec()).unwrap())
    }

    async fn json(
        &self,
        method: &str,
        path: &str,
        token: Option<&str>,
        body: Value,
    ) -> (StatusCode, Value) {
        let (status, contents) = self
            .request(method, path, token, "application/json", body.to_string())
            .await;
        (status, serde_json::from_str(&contents).unwrap())
    }

    async fn register(&self, handle: &str) -> (Uuid, String) {
        let (status, response) = self
            .json(
                "POST",
                "/v1/auth/register",
                None,
                json!({"handle":handle,"display_name":handle,"password":"LocalTestPassword!"}),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED);
        (
            response["user"]["id"].as_str().unwrap().parse().unwrap(),
            response["token"].as_str().unwrap().to_owned(),
        )
    }

    async fn finish(self) {
        self.state.pool.close().await;
        sqlx::query(&format!("DROP SCHEMA {} CASCADE", self.schema))
            .execute(&self.admin)
            .await
            .unwrap();
        self.admin.close().await;
    }
}

#[derive(Default)]
struct GatewayState {
    requests: Vec<Value>,
    allow: Option<Uuid>,
    deny: bool,
    tamper: bool,
}

#[tokio::test]
#[ignore = "requires the dedicated TEST_DATABASE_URL"]
async fn membership_nowpay_checkout_recovers_and_verifies_signed_access() {
    let mut fixture = Fixture::new().await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let gateway = Alipay::fixture(
        format!("http://127.0.0.1:{port}/gateway.do")
            .parse()
            .unwrap(),
    );
    let gateway_state = Arc::new(std::sync::Mutex::new(GatewayState::default()));
    Arc::get_mut(&mut fixture.state.membership).unwrap().gateway = Some(gateway);
    let runtime = fixture.state.membership.clone();
    let mock = gateway_state.clone();
    let mock_server = Router::new().route("/gateway.do", post(move |form: String| {
        let runtime = runtime.clone();
        let mock = mock.clone();
        async move {
            let gateway = runtime.gateway.as_ref().unwrap();
            let (method, body) = gateway.fixture_request(&form);
            let mut mock = mock.lock().unwrap();
            let format_time = |time: DateTime<Utc>| {
                time.with_timezone(&chrono::FixedOffset::east_opt(8 * 3600).unwrap())
                    .format("%Y-%m-%d %H:%M:%S").to_string()
            };
            let response = match method.as_str() {
                "alipay.aipay.nowpaydirect.charge.query" => json!({
                    "code":"10000", "capability_status":"ENABLED", "billing_mode":"ONE_TIME_DURATION",
                    "charging_options":[
                        {"sku_id":"sku_week","display_name":"一周体验","price":"9.90","duration_period":"WEEK"},
                        {"sku_id":"sku_month","display_name":"月卡","price":"49.90","duration_period":"MONTH"},
                        {"sku_id":"sku_quarter","display_name":"季卡","price":"129.00","duration_period":"QUARTER"},
                        {"sku_id":"sku_year","display_name":"年卡","price":"479.04","duration_period":"YEAR"}
                    ]
                }),
                "alipay.aipay.nowpaydirect.purchase.consult" => {
                    let buyer: Uuid = body["external_buyer_id"].as_str().unwrap().parse().unwrap();
                    if mock.deny {
                        json!({"code":"10000","decision":"DENY","capability_status":"DISABLED"})
                    } else if mock.allow == Some(buyer) {
                        let starts = Utc::now() - chrono::Duration::minutes(1);
                        json!({"code":"10000","decision":"ALLOW","capability_status":"DISABLED",
                            "valid_from":format_time(starts), "valid_until":format_time(starts + chrono::Duration::days(7))
                        })
                    } else {
                        json!({"code":"10000","decision":"PURCHASE_REQUIRED","capability_status":"ENABLED"})
                    }
                }
                "alipay.aipay.nowpaydirect.purchase.create" => {
                    assert_eq!(body["sku_id"], "sku_week");
                    assert_eq!(body["callback_url"], "https://test.invalid/membership-return");
                    assert!(body.get("total_amount").is_none());
                    mock.requests.push(body);
                    if mock.requests.len() == 1 {
                        json!({"code":"20000","sub_code":"SYSTEM_ERROR"})
                    } else {
                        json!({
                            "code":"10000",
                            "purchase_url":"alipays://platformapi/startapp?appId=fixture&page=opaque",
                            "purchase_qr_code":"https://mobilecodec.alipay.com/show.htm?code=fixture",
                            "expire_time":format_time(Utc::now()+chrono::Duration::minutes(30))
                        })
                    }
                }
                _ => panic!("Unexpected NowPay method: {method}"),
            };
            let signed = gateway.fixture_response(&method, &response);
            if mock.tamper { signed.replace("DENY", "ALLOW") } else { signed }
        }
    }));
    let server = tokio::spawn(async move { axum::serve(listener, mock_server).await.unwrap() });
    let (user, token) = fixture.register("member_trial").await;
    let (_, other_token) = fixture.register("member_other").await;
    let (http, status) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    assert_eq!(http, StatusCode::OK);
    let prices: Vec<i64> = status["plans"]
        .as_array()
        .unwrap()
        .iter()
        .map(|plan| plan["amount_minor"].as_i64().unwrap())
        .collect();
    assert_eq!(prices, [990, 4990, 12900, 47904]);
    assert_eq!(status["weekly_available"], true);
    assert_eq!(status["active"], false);
    let (http, _) = fixture
        .json("GET", "/v1/plugins/status", Some(&token), Value::Null)
        .await;
    assert_eq!(http, StatusCode::FORBIDDEN);

    let post_order = || {
        fixture.json(
            "POST",
            "/v1/membership/orders",
            Some(&token),
            json!({"sku_id":"sku_week"}),
        )
    };
    let (http, _) = post_order().await;
    assert_eq!(http, StatusCode::SERVICE_UNAVAILABLE);
    let (_, status) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    let pending_id = status["pending_order"]["id"].as_str().unwrap();
    assert_eq!(status["pending_order"]["purchase_url"], Value::Null);
    assert_eq!(status["active"], false);
    let (http, order) = post_order().await;
    assert_eq!(http, StatusCode::OK);
    assert_eq!(order["id"], pending_id);
    assert_eq!(order["amount_minor"], 990);
    assert!(
        order["purchase_url"]
            .as_str()
            .unwrap()
            .starts_with("alipays://")
    );
    {
        let seen = &gateway_state.lock().unwrap().requests;
        assert_eq!(seen.len(), 2);
        assert_eq!(seen[0], seen[1]);
        assert_eq!(seen[0]["external_buyer_id"], user.to_string());
        assert_eq!(seen[0]["out_request_no"], pending_id.replace('-', ""));
    }
    let path = format!("/v1/membership/orders/{pending_id}");
    let (http, _) = fixture
        .json("GET", &path, Some(&other_token), Value::Null)
        .await;
    assert_eq!(http, StatusCode::NOT_FOUND);
    let (_, status) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    assert_eq!(status["active"], false);

    gateway_state.lock().unwrap().allow = Some(user);
    let expire_snapshot = || {
        sqlx::query(
        "UPDATE membership_nowpay_entitlements SET checked_at=now()-interval '1 minute' WHERE user_id=$1"
    ).bind(user).execute(&fixture.state.pool)
    };
    expire_snapshot().await.unwrap();
    let (_, status) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    assert_eq!(status["active"], true);
    assert!(status["expires_at"].is_string());
    assert_eq!(status["pending_order"], Value::Null);
    let (_, order) = fixture.json("GET", &path, Some(&token), Value::Null).await;
    assert_eq!(order["state"], "confirmed");
    assert_eq!(order["purchase_url"], Value::Null);
    let (_, other) = fixture
        .json("GET", "/v1/membership", Some(&other_token), Value::Null)
        .await;
    assert_eq!(other["active"], false);
    assert!(
        reserve_chat(&fixture.state, user, false, None, b"paid")
            .await
            .unwrap()
            .is_none()
    );

    {
        let mut mock = gateway_state.lock().unwrap();
        mock.deny = true;
        mock.tamper = true;
    }
    expire_snapshot().await.unwrap();
    let (http, _) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    assert_eq!(http, StatusCode::SERVICE_UNAVAILABLE);
    assert!(
        require_access(&fixture.state.membership, &fixture.state.pool, user)
            .await
            .is_err()
    );
    {
        let mut mock = gateway_state.lock().unwrap();
        mock.deny = false;
        mock.tamper = false;
        mock.allow = None;
    }
    let (_, status) = fixture
        .json("GET", "/v1/membership", Some(&token), Value::Null)
        .await;
    assert_eq!(status["active"], false);
    assert_eq!(status["weekly_available"], false);
    let (http, result) = post_order().await;
    assert_eq!(http, StatusCode::CONFLICT);
    assert_eq!(result["error"]["code"], "MEMBERSHIP_TRIAL_USED");
    server.abort();
    let _ = server.await;
    fixture.finish().await;
}

#[tokio::test]
#[ignore = "requires the dedicated TEST_DATABASE_URL"]
async fn membership_chat_quota_is_concurrent_scoped_and_replayable() {
    let fixture = Fixture::new().await;
    let (user, _) = fixture.register("member_chat").await;
    let state = &fixture.state;
    let chat = Uuid::new_v4();
    let grant = |conversation, turn| {
        reserve_chat(state, user, true, Some((conversation, turn)), b"fixture")
    };
    for _ in 0..9 {
        let Some(trial::Reservation::New(mut lease)) = grant(chat, Uuid::new_v4()).await.unwrap()
        else {
            panic!()
        };
        lease
            .complete("answer", &json!({"finish_reason":"stop"}))
            .await
            .unwrap();
    }
    let turn = Uuid::new_v4();
    let other = Uuid::new_v4();
    let (first, second) = tokio::join!(grant(chat, turn), grant(chat, other));
    let (mut lease, chosen) = match (first, second) {
        (Ok(Some(trial::Reservation::New(lease))), Err(error)) => {
            assert_eq!(error.code, "FREE_CHAT_LIMIT");
            (lease, turn)
        }
        (Err(error), Ok(Some(trial::Reservation::New(lease)))) => {
            assert_eq!(error.code, "FREE_CHAT_LIMIT");
            (lease, other)
        }
        _ => panic!("Exactly one concurrent send must claim the last slot"),
    };
    lease
        .complete("tenth", &json!({"finish_reason":"stop"}))
        .await
        .unwrap();
    assert_eq!(trial::remaining(&state.pool, user, chat).await.unwrap(), 0);
    match grant(chat, chosen).await.unwrap() {
        Some(trial::Reservation::Replay { answer, .. }) => assert_eq!(answer, "tenth"),
        _ => panic!("A completed retry must replay the saved response"),
    }
    let fresh = Uuid::new_v4();
    let new = grant(fresh, Uuid::new_v4()).await.unwrap();
    assert!(matches!(new, Some(trial::Reservation::New(_))));
    drop(new);
    assert_eq!(
        trial::remaining(&state.pool, user, fresh).await.unwrap(),
        10
    );
    fixture.finish().await;
}
