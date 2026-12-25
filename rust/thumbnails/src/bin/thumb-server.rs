//! `POST /thumbnail` (a PDF) -> PNG, or 422 if the PDF can't be read.
//! Usage: thumb-server <libpdfium.so> <port>

use axum::{Router, body::Bytes, extract::DefaultBodyLimit, http::StatusCode, routing::post};

async fn thumbnail(pdf: Bytes) -> Result<([(&'static str, &'static str); 1], Vec<u8>), StatusCode> {
    tokio::task::spawn_blocking(move || scoreguide_thumbnails::render(&pdf))
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
        .map(|png| ([("content-type", "image/png")], png))
        .ok_or(StatusCode::UNPROCESSABLE_ENTITY)
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let (Some(lib), Some(port)) = (args.next(), args.next()) else {
        return Err("usage: thumb-server <libpdfium.so> <port>".into());
    };
    scoreguide_thumbnails::init(&lib)?;
    let app = Router::new()
        .route("/thumbnail", post(thumbnail))
        .layer(DefaultBodyLimit::max(50 << 20));
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port.parse()?)).await?;
    axum::serve(listener, app).await?;
    Ok(())
}
