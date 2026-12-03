use std::{
    collections::{BTreeMap, HashSet},
    env, fs,
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, FixedOffset, NaiveDateTime, Utc};
use futures_util::StreamExt;
use rand::rngs::OsRng;
use reqwest::{Client, Url};
use rsa::{
    RsaPrivateKey, RsaPublicKey,
    pkcs1::{DecodeRsaPrivateKey, DecodeRsaPublicKey},
    pkcs1v15::{Signature, SigningKey, VerifyingKey},
    pkcs8::{DecodePrivateKey, DecodePublicKey},
    signature::{RandomizedSigner, SignatureEncoding, Verifier},
    traits::PublicKeyParts,
};
use serde::Deserialize;
use serde_json::{Value, json, value::RawValue};
use sha2::Sha256;
use tokio::sync::Mutex;
use uuid::Uuid;

use super::Plan;

const NOWPAY_GATEWAY: &str = "https://openapi.alipay.com/gateway.do";
const CHARGE_QUERY: &str = "alipay.aipay.nowpaydirect.charge.query";
const PURCHASE_CONSULT: &str = "alipay.aipay.nowpaydirect.purchase.consult";
const PURCHASE_CREATE: &str = "alipay.aipay.nowpaydirect.purchase.create";
type Fields = BTreeMap<String, String>;
type GatewayResult<T> = Result<T, &'static str>;

pub struct Alipay {
    pub app_id: String,
    pub product_id: String,
    pub callback_url: Option<Url>,
    sign: SigningKey<Sha256>,
    verify: VerifyingKey<Sha256>,
    endpoint: Url,
    client: Client,
    catalog: Mutex<Option<(Instant, Vec<Plan>)>>,
}

pub(super) enum Access {
    Allow {
        from: DateTime<Utc>,
        until: DateTime<Utc>,
    },
    PurchaseRequired {
        enabled: bool,
    },
    Deny,
}

pub(super) struct Purchase {
    pub url: String,
    pub qr_code: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Deserialize)]
struct Charge {
    capability_status: String,
    billing_mode: Option<String>,
    charging_options: Vec<ChargingOption>,
}

#[derive(Deserialize)]
struct ChargingOption {
    sku_id: String,
    display_name: String,
    duration_period: Option<String>,
    price: String,
}

fn key_file(name: &'static str) -> GatewayResult<String> {
    let path = env::var(name).map_err(|_| name)?;
    fs::read_to_string(path).map_err(|_| name)
}

fn private_key(value: &str) -> GatewayResult<RsaPrivateKey> {
    let value = value.trim();
    if value.starts_with("-----BEGIN") {
        return RsaPrivateKey::from_pkcs8_pem(value)
            .or_else(|_| RsaPrivateKey::from_pkcs1_pem(value))
            .map_err(|_| "Invalid Alipay app private key");
    }
    let der = decode_key(value)?;
    RsaPrivateKey::from_pkcs8_der(&der)
        .or_else(|_| RsaPrivateKey::from_pkcs1_der(&der))
        .map_err(|_| "Invalid Alipay app private key")
}

fn public_key(value: &str) -> GatewayResult<RsaPublicKey> {
    let value = value.trim();
    if value.starts_with("-----BEGIN") {
        return RsaPublicKey::from_public_key_pem(value)
            .or_else(|_| RsaPublicKey::from_pkcs1_pem(value))
            .map_err(|_| "Invalid Alipay public key");
    }
    let der = decode_key(value)?;
    RsaPublicKey::from_public_key_der(&der)
        .or_else(|_| RsaPublicKey::from_pkcs1_der(&der))
        .map_err(|_| "Invalid Alipay public key")
}

fn decode_key(input: &str) -> GatewayResult<Vec<u8>> {
    let base64: String = input.chars().filter(|c| !c.is_ascii_whitespace()).collect();
    STANDARD
        .decode(base64)
        .map_err(|_| "Invalid Alipay key encoding")
}

pub(super) fn identifier(value: &str, max: usize) -> bool {
    !value.is_empty()
        && value.len() <= max
        && !value.chars().any(|c| c.is_whitespace() || c.is_control())
}

fn amount_minor(value: &str) -> Option<i32> {
    let (whole, fraction) = value.split_once('.').unwrap_or((value, ""));
    if whole.is_empty()
        || !whole.bytes().all(|b| b.is_ascii_digit())
        || fraction.len() > 2
        || !fraction.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let cents = match fraction.len() {
        0 => 0,
        1 => fraction.parse::<i32>().ok()? * 10,
        _ => fraction.parse::<i32>().ok()?,
    };
    whole
        .parse::<i32>()
        .ok()?
        .checked_mul(100)?
        .checked_add(cents)
}

fn canonical(fields: &Fields) -> String {
    fields
        .iter()
        .filter(|(name, value)| !value.is_empty() && *name != "sign")
        .map(|(name, value)| format!("{name}={value}"))
        .collect::<Vec<_>>()
        .join("&")
}

fn shanghai_offset() -> FixedOffset {
    FixedOffset::east_opt(8 * 3600).expect("valid UTC offset")
}

fn gateway_time(value: &str) -> GatewayResult<DateTime<Utc>> {
    NaiveDateTime::parse_from_str(value, "%Y-%m-%d %H:%M:%S")
        .ok()
        .and_then(|date| date.and_local_timezone(shanghai_offset()).single())
        .map(|date| date.to_utc())
        .ok_or("Invalid Alipay timestamp")
}

fn parse_url(value: &str) -> GatewayResult<Url> {
    if value.len() > 512 || value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Invalid Alipay URL");
    }
    let url = Url::parse(value).map_err(|_| "Invalid Alipay URL")?;
    if url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
    {
        return Err("Invalid Alipay URL");
    }
    Ok(url)
}

fn is_payment_url(value: &str, allow_app_link: bool) -> bool {
    parse_url(value).is_ok_and(|url| {
        url.port().is_none()
            && match (url.scheme(), url.host_str()) {
                ("https", Some(host)) => host == "alipay.com" || host.ends_with(".alipay.com"),
                ("alipays", Some("platformapi")) => allow_app_link && url.path() == "/startapp",
                _ => false,
            }
    })
}

impl Alipay {
    pub fn from_env() -> GatewayResult<Option<Self>> {
        let Some(product_id) = env::var("Q_NOWPAY_PRODUCT_ID")
            .ok()
            .filter(|v| !v.is_empty())
        else {
            return Ok(None);
        };
        let app_id = env::var("Q_ALIPAY_APP_ID").map_err(|_| "Set Q_ALIPAY_APP_ID")?;
        if !identifier(&product_id, 128)
            || !identifier(&app_id, 32)
            || !app_id.bytes().all(|b| b.is_ascii_digit())
        {
            return Err("Invalid Alipay app ID or NowPay product ID");
        }
        let private = private_key(&key_file("Q_ALIPAY_APP_PRIVATE_KEY_FILE")?)?;
        let public = public_key(&key_file("Q_ALIPAY_PUBLIC_KEY_FILE")?)?;
        if private.n().bits() != 2048 || public.n().bits() != 2048 {
            return Err("Alipay RSA2 requires 2048-bit keys");
        }
        let callback_url = env::var("Q_ALIPAY_RETURN_URL")
            .ok()
            .filter(|v| !v.is_empty())
            .map(|value| parse_url(&value))
            .transpose()?;
        if callback_url
            .as_ref()
            .is_some_and(|url| url.scheme() != "https")
        {
            return Err("Q_ALIPAY_RETURN_URL must use HTTPS");
        }
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()
            .map_err(|_| "Could not initialize Alipay transport")?;
        Ok(Some(Self {
            app_id,
            product_id,
            sign: SigningKey::new(private),
            verify: VerifyingKey::new(public),
            callback_url,
            endpoint: NOWPAY_GATEWAY.parse().expect("valid Alipay gateway"),
            client,
            catalog: Mutex::default(),
        }))
    }

    fn signature(&self, message: &str) -> GatewayResult<String> {
        let signature = self
            .sign
            .try_sign_with_rng(&mut OsRng, message.as_bytes())
            .map_err(|_| "Could not sign Alipay request")?;
        Ok(STANDARD.encode(signature.to_bytes()))
    }

    fn verify(&self, message: &str, encoded: &str) -> GatewayResult<()> {
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|_| "Invalid Alipay signature")?;
        let signature =
            Signature::try_from(bytes.as_slice()).map_err(|_| "Invalid Alipay signature")?;
        self.verify
            .verify(message.as_bytes(), &signature)
            .map_err(|_| "Invalid Alipay signature")
    }

    async fn rpc(&self, method: &str, business: Value) -> GatewayResult<Value> {
        let mut fields = Fields::from([
            ("app_id".into(), self.app_id.clone()),
            ("method".into(), method.into()),
            ("format".into(), "JSON".into()),
            ("charset".into(), "utf-8".into()),
            ("sign_type".into(), "RSA2".into()),
            ("version".into(), "1.0".into()),
            (
                "timestamp".into(),
                Utc::now()
                    .with_timezone(&shanghai_offset())
                    .format("%Y-%m-%d %H:%M:%S")
                    .to_string(),
            ),
            ("biz_content".into(), business.to_string()),
        ]);
        fields.insert("sign".into(), self.signature(&canonical(&fields))?);
        let payload = form_urlencoded::Serializer::new(String::new())
            .extend_pairs(fields)
            .finish();
        let response = self
            .client
            .post(self.endpoint.clone())
            .header(
                "content-type",
                "application/x-www-form-urlencoded; charset=utf-8",
            )
            .body(payload)
            .send()
            .await
            .map_err(|_| "Alipay request failed")?
            .error_for_status()
            .map_err(|_| "Alipay HTTP error")?;
        let mut stream = response.bytes_stream();
        let mut bytes = Vec::new();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|_| "Alipay response interrupted")?;
            if bytes.len() + chunk.len() > 64 * 1024 {
                return Err("Alipay response too large");
            }
            bytes.extend_from_slice(&chunk);
        }
        self.decode_response(method, &bytes)
    }

    fn decode_response(&self, method: &str, bytes: &[u8]) -> GatewayResult<Value> {
        let reply: BTreeMap<String, &RawValue> =
            serde_json::from_slice(bytes).map_err(|_| "Invalid Alipay response")?;
        let field = format!("{}_response", method.replace('.', "_"));
        let body = reply.get(&field).ok_or("Missing Alipay response")?;
        let signature: &str = serde_json::from_str(
            reply
                .get("sign")
                .ok_or("Missing Alipay response signature")?
                .get(),
        )
        .map_err(|_| "Invalid Alipay response signature")?;
        self.verify(body.get(), signature)?;
        serde_json::from_str(body.get()).map_err(|_| "Invalid Alipay response")
    }

    pub(super) async fn plans(&self) -> GatewayResult<Vec<Plan>> {
        let mut catalog = self.catalog.lock().await;
        if let Some((observed, plans)) = catalog.as_ref()
            && observed.elapsed() < Duration::from_secs(15)
        {
            return Ok(plans.clone());
        }
        let response = self
            .rpc(CHARGE_QUERY, json!({"out_product_id": self.product_id}))
            .await?;
        if response["code"] != "10000" {
            return Err("Alipay could not query product charging options");
        }
        let charge: Charge =
            serde_json::from_value(response).map_err(|_| "Invalid Alipay charging options")?;
        let plans: Vec<Plan> = if charge.capability_status == "ENABLED"
            && charge.billing_mode.as_deref() == Some("ONE_TIME_DURATION")
        {
            charge
                .charging_options
                .into_iter()
                .map(Plan::try_from)
                .collect::<GatewayResult<_>>()?
        } else {
            vec![]
        };
        if plans
            .iter()
            .map(|plan| &plan.sku_id)
            .collect::<HashSet<_>>()
            .len()
            != plans.len()
        {
            return Err("Duplicate Alipay charging option");
        }
        *catalog = Some((Instant::now(), plans.clone()));
        Ok(plans)
    }

    pub(super) async fn consult(&self, buyer: Uuid) -> GatewayResult<Access> {
        let response = self
            .rpc(
                PURCHASE_CONSULT,
                json!({"out_product_id": self.product_id, "external_buyer_id": buyer}),
            )
            .await?;
        if response["code"] != "10000" {
            return Err("Alipay could not query membership access");
        }
        match response["decision"].as_str() {
            Some("ALLOW") => {
                let from = gateway_time(response["valid_from"].as_str().unwrap_or_default())?;
                let until = gateway_time(response["valid_until"].as_str().unwrap_or_default())?;
                if from >= until {
                    return Err("Invalid Alipay entitlement period");
                }
                Ok(Access::Allow { from, until })
            }
            Some("PURCHASE_REQUIRED") => Ok(Access::PurchaseRequired {
                enabled: response["capability_status"] == "ENABLED",
            }),
            Some("DENY") => Ok(Access::Deny),
            _ => Err("Unknown Alipay access decision"),
        }
    }

    pub(super) async fn purchase(
        &self,
        id: Uuid,
        buyer: Uuid,
        sku_id: &str,
        callback_url: Option<&str>,
    ) -> GatewayResult<Option<Purchase>> {
        let mut business = json!({
            "out_request_no": id.simple().to_string(),
            "out_product_id": self.product_id,
            "external_buyer_id": buyer,
            "sku_id": sku_id,
        });
        if let Some(callback_url) = callback_url {
            business["callback_url"] = json!(callback_url);
        }
        let response = self.rpc(PURCHASE_CREATE, business).await?;
        if response["code"] != "10000" {
            return match response["sub_code"].as_str() {
                Some("NOW_PAY_CHARGING_OPTION_UNAVAILABLE" | "NOW_PAY_PRODUCT_NOT_PURCHASABLE") => {
                    Ok(None)
                }
                _ => Err("Alipay purchase link result is unconfirmed"),
            };
        }
        let url = response["purchase_url"].as_str().unwrap_or_default();
        let qr_code = response["purchase_qr_code"].as_str().unwrap_or_default();
        if !is_payment_url(url, true) || !is_payment_url(qr_code, false) {
            return Err("Invalid Alipay purchase link");
        }
        Ok(Some(Purchase {
            url: url.into(),
            qr_code: qr_code.into(),
            expires_at: gateway_time(response["expire_time"].as_str().unwrap_or_default())?,
        }))
    }

    #[cfg(test)]
    pub(super) fn fixture(endpoint: Url) -> Self {
        let key = RsaPrivateKey::new(&mut OsRng, 2048).unwrap();
        Self {
            app_id: "2026120100000000".into(),
            product_id: "fixture_nowpay_product".into(),
            callback_url: Some("https://test.invalid/membership-return".parse().unwrap()),
            sign: SigningKey::new(key.clone()),
            verify: VerifyingKey::new(key.to_public_key()),
            endpoint,
            client: Client::new(),
            catalog: Mutex::default(),
        }
    }

    #[cfg(test)]
    pub(super) fn fixture_request(&self, form: &str) -> (String, Value) {
        let fields: Fields = form_urlencoded::parse(form.as_bytes())
            .into_owned()
            .collect();
        self.verify(&canonical(&fields), &fields["sign"]).unwrap();
        assert_eq!(fields["app_id"], self.app_id);
        assert_eq!(fields["sign_type"], "RSA2");
        assert_eq!(fields["charset"], "utf-8");
        assert_eq!(fields["version"], "1.0");
        let body: Value = serde_json::from_str(&fields["biz_content"]).unwrap();
        assert_eq!(body["out_product_id"], self.product_id);
        (fields["method"].clone(), body)
    }

    #[cfg(test)]
    pub(super) fn fixture_response(&self, method: &str, content: &Value) -> String {
        let payload = content.to_string();
        let name = format!("{}_response", method.replace('.', "_"));
        let signature = self.signature(&payload).unwrap();
        format!(r#"{{"{name}":{payload},"sign":"{signature}"}}"#)
    }
}

impl TryFrom<ChargingOption> for Plan {
    type Error = &'static str;

    fn try_from(option: ChargingOption) -> GatewayResult<Self> {
        let (id, months, days) = match option.duration_period.as_deref() {
            Some("WEEK") => ("week", 0, 7),
            Some("MONTH") => ("month", 1, 0),
            Some("QUARTER") => ("quarter", 3, 0),
            Some("YEAR") => ("year", 12, 0),
            _ => return Err("Unsupported Alipay duration period"),
        };
        if !identifier(&option.sku_id, 64) || option.display_name.trim().is_empty() {
            return Err("Invalid Alipay charging option");
        }
        Ok(Self {
            id,
            sku_id: option.sku_id,
            display_name: option.display_name,
            amount_minor: amount_minor(&option.price)
                .filter(|amount| *amount > 0)
                .ok_or("Invalid Alipay charging option price")?,
            duration_months: months,
            duration_days: days,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_raw_response_before_reading_business_fields() {
        let gateway = Alipay::fixture("http://127.0.0.1/".parse().unwrap());
        let response = gateway.fixture_response(PURCHASE_CONSULT, &json!({"decision":"DENY"}));
        assert_eq!(
            gateway
                .decode_response(PURCHASE_CONSULT, response.as_bytes())
                .unwrap()["decision"],
            "DENY"
        );
        let changed = response.replace("DENY", "ALLOW");
        assert!(
            gateway
                .decode_response(PURCHASE_CONSULT, changed.as_bytes())
                .is_err()
        );
        assert!(
            gateway
                .decode_response(CHARGE_QUERY, response.as_bytes())
                .is_err()
        );
        assert_eq!(amount_minor("49.90"), Some(4990));
        assert_eq!(amount_minor("49.9"), Some(4990));
        assert_eq!(amount_minor("49.900"), None);
        assert!(is_payment_url(
            "alipays://platformapi/startapp?page=opaque",
            true
        ));
        assert!(is_payment_url(
            "https://mobilecodec.alipay.com/show.htm?code=opaque",
            false
        ));
        assert!(!is_payment_url(
            "https://mobilecodec.alipay.com.example.org/show.htm",
            false
        ));
    }
}
