//! Session tokens, as `backend/app/users.py` checks them.

use axum::http::{HeaderMap, Method, header};
use chrono::Utc;
use jsonwebtoken::{Algorithm, Validation, decode};
use serde::Deserialize;
use sha2::{Digest, Sha256};

use crate::{App, db};

#[derive(Deserialize)]
struct Claims {
    sub: String,
    purpose: Option<serde_json::Value>,
    pwd_fp: Option<String>,
}

/// The id of the signed-in account, or `None` when Python must decide: no
/// valid session, a write by the demo account, or the first visit of the day
/// (which Python counts).
pub async fn user_id(app: &App, method: &Method, headers: &HeaderMap) -> Option<i32> {
    // A browser calling directly (CORS); the site's own server sends no Origin.
    if headers.contains_key(header::ORIGIN) {
        return None;
    }
    let token = headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")?;
    let mut rules = Validation::new(Algorithm::HS256);
    rules.leeway = 0;
    rules.validate_nbf = true;
    let claims = decode::<Claims>(token, &app.jwt_key, &rules).ok()?.claims;
    if claims.purpose.is_some() {
        return None;
    }
    let user = db::user(&app.db, &claims.sub).await.ok()??;
    let password = user.password.unwrap_or_default();
    if claims.pwd_fp.is_some_and(|fp| fp != fingerprint(&password)) {
        return None;
    }
    let python_decides = match user.role.as_str() {
        "user" => user.last_seen != Some(Utc::now().date_naive()),
        "demo" => method != Method::GET,
        _ => false,
    };
    (!python_decides).then_some(user.id)
}

fn fingerprint(password_hash: &str) -> String {
    let digest = Sha256::digest(password_hash.as_bytes());
    digest
        .iter()
        .take(8)
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn fingerprint_is_python_s() {
        // hashlib.sha256(b"abc").hexdigest()[:16]
        assert_eq!(super::fingerprint("abc"), "ba7816bf8f01cfea");
    }
}
