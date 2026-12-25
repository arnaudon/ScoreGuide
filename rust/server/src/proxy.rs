//! Pass a request to the Python backend, streaming both bodies.

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::uri::{Authority, Scheme};
use axum::http::{HeaderMap, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use hyper_util::client::legacy::{Client, connect::HttpConnector};
use hyper_util::rt::TokioExecutor;

use crate::App;

#[derive(Clone)]
pub struct Python {
    client: Client<HttpConnector, Body>,
    authority: Authority,
}

impl Python {
    /// `url`: `http://host:port`.
    pub fn new(url: &str) -> Self {
        let uri: Uri = url.parse().expect("PYTHON_URL is not a URL");
        Self {
            client: Client::builder(TokioExecutor::new()).build_http(),
            authority: uri.authority().expect("PYTHON_URL has no host").clone(),
        }
    }

    pub async fn send(&self, mut request: Request) -> Response {
        let mut uri = request.uri().clone().into_parts();
        uri.scheme = Some(Scheme::HTTP);
        uri.authority = Some(self.authority.clone());
        let Ok(uri) = Uri::from_parts(uri) else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        *request.uri_mut() = uri;
        drop_hop_headers(request.headers_mut());
        match self.client.request(request).await {
            Ok(mut answer) => {
                drop_hop_headers(answer.headers_mut());
                answer.map(Body::new).into_response()
            }
            Err(error) => {
                eprintln!("python backend: {error}");
                StatusCode::BAD_GATEWAY.into_response()
            }
        }
    }
}

/// Headers about one connection, not the message.
fn drop_hop_headers(headers: &mut HeaderMap) {
    for name in [
        header::CONNECTION,
        header::TRANSFER_ENCODING,
        header::UPGRADE,
        header::TE,
        header::TRAILER,
    ] {
        headers.remove(name);
    }
    headers.remove("keep-alive");
}

pub async fn forward(State(app): State<App>, request: Request) -> Response {
    app.python.send(request).await
}
