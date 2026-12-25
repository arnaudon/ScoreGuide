//! ScoreGuide's backend, partly in Rust (trial).
//!
//! It answers the library, score and annotation requests itself. Everything
//! else goes to the Python backend, and so does any request here that isn't
//! plainly valid (bad token, body or id, first visit of the day): Python then
//! writes the error or the statistics, and the two can't disagree on them.
//!
//! Environment: DATABASE_URL, JWT_SECRET_KEY, PYTHON_URL, PORT (8000).

mod auth;
mod db;
mod proxy;
mod routes;

use std::env::var;

use axum::Router;
use axum::routing::{get, post, put};
use sqlx::postgres::{PgPool, PgPoolOptions};

#[derive(Clone)]
pub struct App {
    db: PgPool,
    jwt_key: jsonwebtoken::DecodingKey,
    python: proxy::Python,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let need = |name: &str| var(name).map_err(|_| format!("{name} is not set"));
    let app = App {
        db: PgPoolOptions::new()
            .max_connections(5)
            .connect(&need("DATABASE_URL")?)
            .await?,
        jwt_key: jsonwebtoken::DecodingKey::from_secret(need("JWT_SECRET_KEY")?.as_bytes())?,
        python: proxy::Python::new(&need("PYTHON_URL")?),
    };
    let port = var("PORT").unwrap_or_else(|_| "8000".into()).parse()?;
    // A method missing here (POST /scores, DELETE /scores/{id}...) is Python's.
    let python = get(proxy::forward).fallback(proxy::forward);
    let router = Router::new()
        .route("/scores", get(routes::scores).fallback(proxy::forward))
        .route(
            "/scores/{score_id}",
            get(routes::score).fallback(proxy::forward),
        )
        .route(
            "/scores/{score_id}/play",
            post(routes::play).fallback(proxy::forward),
        )
        .route(
            "/scores/{score_id}/favorite",
            put(routes::favorite).fallback(proxy::forward),
        )
        .route(
            "/scores/{score_id}/annotations",
            get(routes::annotations)
                .post(routes::add_annotation)
                .delete(routes::clear_annotations)
                .fallback(proxy::forward),
        )
        .route(
            "/scores/{score_id}/annotations/{annotation_id}",
            put(routes::update_annotation)
                .delete(routes::delete_annotation)
                .fallback(proxy::forward),
        )
        .fallback_service(python.with_state(app.clone()))
        .with_state(app);
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    axum::serve(listener, router).await?;
    Ok(())
}
