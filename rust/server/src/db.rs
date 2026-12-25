//! Queries, and the rows as Python's JSON shows them.

use chrono::{NaiveDate, NaiveDateTime};
use serde::{Serialize, Serializer};
use serde_json::Value;
use sqlx::{FromRow, PgPool, Result};

#[derive(FromRow)]
pub struct User {
    pub id: i32,
    pub password: Option<String>,
    pub role: String,
    pub last_seen: Option<NaiveDate>,
}

pub async fn user(db: &PgPool, username: &str) -> Result<Option<User>> {
    sqlx::query_as(r#"SELECT id, password, role, last_seen FROM "user" WHERE username = $1"#)
        .bind(username)
        .fetch_optional(db)
        .await
}

#[derive(FromRow, Serialize)]
pub struct Score {
    title: String,
    composer: String,
    year: i32,
    period: String,
    genre: String,
    form: String,
    style: String,
    key: String,
    instrumentation: String,
    id: i32,
    pdf_path: String,
    pdf_size: i32,
    number_of_plays: i32,
    #[serde(serialize_with = "optional_time")]
    last_played_at: Option<NaiveDateTime>,
    favorite: bool,
    collection: bool,
    source: String,
    imslp_id: Option<i32>,
    user_id: Option<i32>,
    short_description: String,
    short_description_fr: String,
    long_description: String,
    long_description_fr: String,
    youtube_url: String,
    difficulty: String,
    notable_interpreters: String,
}

macro_rules! score_columns {
    () => {
        "title, composer, year, period, genre, form, style, key, instrumentation, id, \
         pdf_path, pdf_size, number_of_plays, last_played_at, favorite, collection, source, \
         imslp_id, user_id, short_description, short_description_fr, long_description, \
         long_description_fr, youtube_url, difficulty, notable_interpreters"
    };
}

pub async fn scores(db: &PgPool, user: i32) -> Result<Vec<Score>> {
    sqlx::query_as(concat!(
        "SELECT ",
        score_columns!(),
        " FROM score WHERE user_id = $1"
    ))
    .bind(user)
    .fetch_all(db)
    .await
}

pub async fn score(db: &PgPool, user: i32, id: i32) -> Result<Option<Score>> {
    sqlx::query_as(concat!(
        "SELECT ",
        score_columns!(),
        " FROM score WHERE user_id = $1 AND id = $2"
    ))
    .bind(user)
    .bind(id)
    .fetch_optional(db)
    .await
}

/// One play per sitting: reopening within 30 minutes only moves the time.
pub async fn play(db: &PgPool, user: i32, id: i32) -> Result<Option<Score>> {
    sqlx::query_as(concat!(
        "UPDATE score SET last_played_at = now() AT TIME ZONE 'utc', number_of_plays = \
         number_of_plays + CASE WHEN last_played_at >= now() AT TIME ZONE 'utc' \
         - interval '30 minutes' THEN 0 ELSE 1 END \
         WHERE user_id = $1 AND id = $2 RETURNING ",
        score_columns!()
    ))
    .bind(user)
    .bind(id)
    .fetch_optional(db)
    .await
}

pub async fn favorite(db: &PgPool, user: i32, id: i32, on: bool) -> Result<Option<Score>> {
    sqlx::query_as(concat!(
        "UPDATE score SET favorite = $3 WHERE user_id = $1 AND id = $2 RETURNING ",
        score_columns!()
    ))
    .bind(user)
    .bind(id)
    .bind(on)
    .fetch_optional(db)
    .await
}

pub async fn owns_score(db: &PgPool, user: i32, id: i32) -> Result<bool> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM score WHERE user_id = $1 AND id = $2)")
        .bind(user)
        .bind(id)
        .fetch_one(db)
        .await
}

#[derive(FromRow, Serialize)]
pub struct Annotation {
    id: i32,
    score_id: i32,
    user_id: i32,
    page: i32,
    kind: String,
    data: Value,
    #[serde(serialize_with = "time")]
    created_at: NaiveDateTime,
    #[serde(serialize_with = "time")]
    updated_at: NaiveDateTime,
}

macro_rules! annotation_columns {
    () => {
        "id, score_id, user_id, page, kind, data, created_at, updated_at"
    };
}

pub async fn annotations(db: &PgPool, user: i32, score: i32) -> Result<Vec<Annotation>> {
    sqlx::query_as(concat!(
        "SELECT ",
        annotation_columns!(),
        " FROM annotation WHERE score_id = $1 AND user_id = $2 ORDER BY id"
    ))
    .bind(score)
    .bind(user)
    .fetch_all(db)
    .await
}

pub async fn count_annotations(db: &PgPool, score: i32) -> Result<i64> {
    sqlx::query_scalar("SELECT count(*) FROM annotation WHERE score_id = $1")
        .bind(score)
        .fetch_one(db)
        .await
}

pub async fn add_annotation(
    db: &PgPool,
    user: i32,
    score: i32,
    page: i32,
    kind: &str,
    data: &str,
) -> Result<Annotation> {
    sqlx::query_as(concat!(
        "INSERT INTO annotation (score_id, user_id, page, kind, data, created_at, updated_at) \
         VALUES ($1, $2, $3, $4, $5::text::json, now() AT TIME ZONE 'utc', now() AT TIME ZONE 'utc') \
         RETURNING ",
        annotation_columns!()
    ))
    .bind(score)
    .bind(user)
    .bind(page)
    .bind(kind)
    .bind(data)
    .fetch_one(db)
    .await
}

pub async fn update_annotation(
    db: &PgPool,
    user: i32,
    (score, id): (i32, i32),
    page: i32,
    kind: &str,
    data: &str,
) -> Result<Option<Annotation>> {
    sqlx::query_as(concat!(
        "UPDATE annotation SET page = $4, kind = $5, data = $6::text::json, \
         updated_at = now() AT TIME ZONE 'utc' \
         WHERE id = $1 AND score_id = $2 AND user_id = $3 RETURNING ",
        annotation_columns!()
    ))
    .bind(id)
    .bind(score)
    .bind(user)
    .bind(page)
    .bind(kind)
    .bind(data)
    .fetch_optional(db)
    .await
}

/// Whether there was one to delete.
pub async fn delete_annotation(db: &PgPool, user: i32, (score, id): (i32, i32)) -> Result<bool> {
    let done =
        sqlx::query("DELETE FROM annotation WHERE id = $1 AND score_id = $2 AND user_id = $3")
            .bind(id)
            .bind(score)
            .bind(user)
            .execute(db)
            .await?;
    Ok(done.rows_affected() > 0)
}

pub async fn clear_annotations(
    db: &PgPool,
    user: i32,
    score: i32,
    page: Option<i32>,
) -> Result<()> {
    sqlx::query(
        "DELETE FROM annotation WHERE score_id = $1 AND user_id = $2 \
         AND ($3::int IS NULL OR page = $3)",
    )
    .bind(score)
    .bind(user)
    .bind(page)
    .execute(db)
    .await?;
    Ok(())
}

/// Python's isoformat(): microseconds in full, or left out when zero.
fn iso(at: &NaiveDateTime) -> String {
    let whole = at.and_utc().timestamp_subsec_micros() == 0;
    at.format(if whole {
        "%Y-%m-%dT%H:%M:%S"
    } else {
        "%Y-%m-%dT%H:%M:%S%.6f"
    })
    .to_string()
}

fn time<S: Serializer>(at: &NaiveDateTime, out: S) -> std::result::Result<S::Ok, S::Error> {
    out.serialize_str(&iso(at))
}

fn optional_time<S: Serializer>(
    at: &Option<NaiveDateTime>,
    out: S,
) -> std::result::Result<S::Ok, S::Error> {
    at.as_ref().map(iso).serialize(out)
}
