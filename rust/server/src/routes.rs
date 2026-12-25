//! The requests answered in Rust (`main.py` and `annotations.py`).

use axum::Json;
use axum::body::{Body, to_bytes};
use axum::extract::{Path, Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::{App, auth, db};

const MAX_ANNOTATIONS_PER_SCORE: i64 = 5000;
/// Several times the largest valid annotation (5000 points).
const MAX_BODY: usize = 8 << 20;

pub struct Failed;

impl From<sqlx::Error> for Failed {
    fn from(error: sqlx::Error) -> Self {
        eprintln!("database: {error}");
        Self
    }
}

impl IntoResponse for Failed {
    fn into_response(self) -> Response {
        (StatusCode::INTERNAL_SERVER_ERROR, "Internal Server Error").into_response()
    }
}

type Answer = Result<Response, Failed>;

fn error(status: StatusCode, detail: &str) -> Response {
    (status, Json(json!({ "detail": detail }))).into_response()
}

fn found<T: Serialize>(row: Option<T>, what: &str) -> Response {
    match row {
        Some(row) => Json(row).into_response(),
        None => error(StatusCode::NOT_FOUND, &format!("{what} not found")),
    }
}

/// The signed-in user's id, or hand the request to Python.
macro_rules! user_or_python {
    ($app:expr, $request:expr) => {
        match auth::user_id(&$app, $request.method(), $request.headers()).await {
            Some(id) => id,
            None => return Ok($app.python.send($request).await),
        }
    };
}

/// A path id, or hand the request to Python.
macro_rules! id_or_python {
    ($app:expr, $request:expr, $id:expr) => {
        match $id.parse::<i32>() {
            Ok(id) => id,
            Err(_) => return Ok($app.python.send($request).await),
        }
    };
}

/// The valid JSON body, or hand the request (body included) to Python.
macro_rules! body_or_python {
    ($app:expr, $request:expr, $parse:expr) => {{
        let (parts, body) = $request.into_parts();
        let Ok(bytes) = to_bytes(body, MAX_BODY).await else {
            return Ok(StatusCode::PAYLOAD_TOO_LARGE.into_response());
        };
        let json = parts
            .headers
            .get("content-type")
            .is_some_and(|kind| kind.as_bytes().starts_with(b"application/json"));
        match json.then(|| $parse(&bytes)).flatten() {
            Some(body) => body,
            None => {
                let request = Request::from_parts(parts, Body::from(bytes));
                return Ok($app.python.send(request).await);
            }
        }
    }};
}

pub async fn scores(State(app): State<App>, request: Request) -> Answer {
    let user = user_or_python!(app, request);
    Ok(Json(db::scores(&app.db, user).await?).into_response())
}

pub async fn score(State(app): State<App>, Path(id): Path<String>, request: Request) -> Answer {
    let id = id_or_python!(app, request, id);
    let user = user_or_python!(app, request);
    Ok(found(db::score(&app.db, user, id).await?, "Score"))
}

/// Answers `null` for a score that isn't the caller's, as Python does.
pub async fn play(State(app): State<App>, Path(id): Path<String>, request: Request) -> Answer {
    let id = id_or_python!(app, request, id);
    let user = user_or_python!(app, request);
    Ok(Json(db::play(&app.db, user, id).await?).into_response())
}

#[derive(Deserialize)]
struct FavoriteIn {
    favorite: bool,
}

pub async fn favorite(State(app): State<App>, Path(id): Path<String>, request: Request) -> Answer {
    let id = id_or_python!(app, request, id);
    let user = user_or_python!(app, request);
    let body: FavoriteIn =
        body_or_python!(app, request, |bytes| serde_json::from_slice(bytes).ok());
    Ok(found(
        db::favorite(&app.db, user, id, body.favorite).await?,
        "Score",
    ))
}

#[derive(Deserialize)]
struct AnnotationIn {
    page: i32,
    data: Mark,
}

/// Field order and defaults are those of `app/models/annotations.py`.
#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Mark {
    Ink {
        points: Vec<(f64, f64)>,
        #[serde(default = "ink_color")]
        color: String,
        #[serde(default = "ink_width")]
        width: f64,
    },
    Text {
        x: f64,
        y: f64,
        text: String,
        #[serde(default = "text_color")]
        color: String,
    },
}

fn ink_color() -> String {
    "#e11d48".into()
}

fn ink_width() -> f64 {
    0.004
}

fn text_color() -> String {
    "#2563eb".into()
}

impl Mark {
    fn kind(&self) -> &'static str {
        match self {
            Self::Ink { .. } => "ink",
            Self::Text { .. } => "text",
        }
    }

    fn is_valid(&self) -> bool {
        let coord = |v: &f64| (0.0..=1.0).contains(v);
        let hex = |color: &str| {
            color.len() == 7
                && color.starts_with('#')
                && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
        };
        match self {
            Self::Ink {
                points,
                color,
                width,
            } => {
                (1..=5000).contains(&points.len())
                    && points.iter().all(|(x, y)| coord(x) && coord(y))
                    && hex(color)
                    && *width > 0.0
                    && *width <= 0.05
            }
            Self::Text { x, y, text, color } => {
                coord(x) && coord(y) && hex(color) && (1..=2000).contains(&text.chars().count())
            }
        }
    }
}

/// Page, kind and stored data of a valid annotation body.
fn annotation(bytes: &[u8]) -> Option<(i32, &'static str, String)> {
    let body: AnnotationIn = serde_json::from_slice(bytes).ok()?;
    if !(1..=100_000).contains(&body.page) || !body.data.is_valid() {
        return None;
    }
    Some((
        body.page,
        body.data.kind(),
        serde_json::to_string(&body.data).ok()?,
    ))
}

pub async fn annotations(
    State(app): State<App>,
    Path(id): Path<String>,
    request: Request,
) -> Answer {
    let id = id_or_python!(app, request, id);
    let user = user_or_python!(app, request);
    if !db::owns_score(&app.db, user, id).await? {
        return Ok(error(StatusCode::NOT_FOUND, "Score not found"));
    }
    Ok(Json(db::annotations(&app.db, user, id).await?).into_response())
}

pub async fn add_annotation(
    State(app): State<App>,
    Path(id): Path<String>,
    request: Request,
) -> Answer {
    let id = id_or_python!(app, request, id);
    let user = user_or_python!(app, request);
    let (page, kind, data) = body_or_python!(app, request, annotation);
    if !db::owns_score(&app.db, user, id).await? {
        return Ok(error(StatusCode::NOT_FOUND, "Score not found"));
    }
    if db::count_annotations(&app.db, id).await? >= MAX_ANNOTATIONS_PER_SCORE {
        return Ok(error(
            StatusCode::CONFLICT,
            "Too many annotations on this score",
        ));
    }
    let row = db::add_annotation(&app.db, user, id, page, kind, &data).await?;
    Ok((StatusCode::CREATED, Json(row)).into_response())
}

pub async fn update_annotation(
    State(app): State<App>,
    Path((score, id)): Path<(String, String)>,
    request: Request,
) -> Answer {
    let ids = (
        id_or_python!(app, request, score),
        id_or_python!(app, request, id),
    );
    let user = user_or_python!(app, request);
    let (page, kind, data) = body_or_python!(app, request, annotation);
    let row = db::update_annotation(&app.db, user, ids, page, kind, &data).await?;
    Ok(found(row, "Annotation"))
}

pub async fn delete_annotation(
    State(app): State<App>,
    Path((score, id)): Path<(String, String)>,
    request: Request,
) -> Answer {
    let ids = (
        id_or_python!(app, request, score),
        id_or_python!(app, request, id),
    );
    let user = user_or_python!(app, request);
    if db::delete_annotation(&app.db, user, ids).await? {
        Ok(StatusCode::NO_CONTENT.into_response())
    } else {
        Ok(error(StatusCode::NOT_FOUND, "Annotation not found"))
    }
}

pub async fn clear_annotations(
    State(app): State<App>,
    Path(id): Path<String>,
    request: Request,
) -> Answer {
    let id = id_or_python!(app, request, id);
    let page = match request.uri().query() {
        None | Some("") => None,
        Some(query) => match query
            .strip_prefix("page=")
            .and_then(|p| p.parse::<i32>().ok())
        {
            Some(page) => Some(page),
            None => return Ok(app.python.send(request).await),
        },
    };
    let user = user_or_python!(app, request);
    if !db::owns_score(&app.db, user, id).await? {
        return Ok(error(StatusCode::NOT_FOUND, "Score not found"));
    }
    db::clear_annotations(&app.db, user, id, page).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}
