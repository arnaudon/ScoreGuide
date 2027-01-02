# Backend (FastAPI, package `app`)

Loaded when working under `backend/`. Stack-wide rules are in the root `CLAUDE.md`.

Tests: `tests/conftest.py` sets `pydantic_ai.models.ALLOW_MODEL_REQUESTS = False` (model `"test"`), overrides the auth dependencies, gives each test its own `DATA_PATH` (`data_path` fixture, with a copy of `real_score.pdf`) and an `uploaded` fixture for owned uploads. Call `sections.wait_idle()` after scheduling a TOC job. A committed SQLModel object dumps empty until `session.refresh`ed.

## Agents (`app/agent.py`)

Three module-level pydantic-ai agents; model from DB `Setting` (`model_main`, `model_imslp`, `model_complete`), else `MODEL` env, default `"test"`. Model and `ModelSettings` are passed per run.

- **Main** (`main_agent`, `run_agent`): library assistant with `Deps(user, scores, contents)` tools only, no SQL. It sees a compact `score_view` per score; collections are flagged as books with their table of contents (`main._collection_contents`). The user's name, instrument and `User.music_profile` go in `<user_profile>`. An `@output_validator` sends back once an answer that attaches no score. Answers then go through `fill_name_placeholders` and `app.score_links.link_scores` (keeps only library ids; finds named scores by catalogue number, title or a lone id).
- **IMSLP** (`imslp_agent`, `run_imslp_agent`): `search_catalogue` (the indexed `imslp.find_works` behind `GET /imslp/search`, keeping only the named composer's works), and `execute_sql` for the rest (years, counts). An `@output_validator` keeps only ids the tools returned, and turns `all_results` (set in the answer or on `search_catalogue`) into every id of the last search (models copy long id lists badly; a long list with gaps is sent back once). `_without_namesakes` drops Schuberth from a Schubert request. Its search tools disappear for the last `IMSLP_ANSWER_STEPS` model calls, so a run that keeps searching still answers. It sends back once an answer that found works but attaches none, and `app/imslp_answer.py` drops lists and any sentence whose numbers, keys or catalogue numbers the attached works don't have. It knows the user's library (`ImslpDeps.library`: `in_library` on results, `library="missing"`, `get_library`; matching in `score_links.LibraryIndex`), and `execute_sql` results over `SQL_RESULT_MAX_CHARS` are refused. SQL goes over MCP via `MCPToolset("http://mcp-postgres:8001/sse")` (resolves only inside compose). Safety: the sidecar runs `--access-mode=restricted` and connects as `mcp_readonly`, which can only SELECT `public.imslp` (30 s `statement_timeout`). The role comes from `postgres-init/01_mcp_readonly.sh` on fresh volumes and `infrastructure/mcp-readonly.sql` on every deploy.
- **Completion** (`complete_agent`, `POST /complete_score {score_id, effort}`): DuckDuckGo-backed metadata. It writes a sectioned `long_description` (`## History` / `## Playing it` / `## Did you know?` / `## Sources`, French headings in `_fr`). `app.sources` drops any link, or `youtube_url`, not seen in the run's search results. The result is clipped to `ScoreUpdate` caps, and empty fields keep the stored values. The score's TOC (`main._contents`) is passed as hints.
  - **Efforts** `quick`/`standard`/`detailed` (`agent.EFFORTS`; default from `main.completion_effort`): `SEARCH_ROUNDS` caps searching steps (the tool is withdrawn by its `prepare` hook) and quick turns thinking off. Detailed adds `read_page` (`DETAILED_MAX_PAGES`, `DETAILED_PAGE_CHARS`; only URLs its own searches returned; `sources.fetch_page_text` refuses non-public hosts, rechecked on each of at most 3 redirects, plus non-HTML and bodies over 2 MB).
  - Plans limit efforts (`plans.PLAN_EFFORTS`; outside the plan → 403 `EFFORT_NOT_IN_PLAN`). Cost estimates per effort come from `plans.completion_estimates`.
  - `main._completing` (in memory; one uvicorn worker) → a second run on the same score answers 409; `GET /scores/{id}/completion` reports progress.
  - An output validator fixes `<br>`, escaped `\n` and one-line sectioned text (`app.models.description.reflow`). A long description with only headings is asked again twice, then dropped (the stored text stays) so the rest of the paid answer is saved.
- `_parse_history` reduces the browser-sent history to text. Inputs are capped in `main.py` (`PROMPT_MAX_LENGTH`, `HISTORY_MAX_*`, `DEPS_MAX_LENGTH`); score text fields have `app.models.scores.TEXT_LIMITS` and `youtube_url` must be http(s) or empty.
- Demo long texts live in `app/demo_texts.py`, with sources.

## AI providers (`app/llm.py`)

Infomaniak only: `infomaniak:<model>` (OpenAI-compatible, `https://api.infomaniak.com/2/ai/<product_id>/openai/v1`). `build_model` refuses other providers (503 before a token is spent); `test` passes. Credentials are set on the admin page (`credential_*` settings, fallback `INFOMANIAK_API_KEY`/`INFOMANIAK_PRODUCT_ID`), and `/admin/credentials` never returns them. `GET /ai-models` (public) lists the models for the privacy page.

## Plans & metering (`app/plans.py`)

- **Plans**: `free`/`pro`, each with a one-off AI credit in francs and a storage limit (env defaults, the admin `plan_limits` setting, per-user `ai_allowance`/`storage_limit_mb`).
- **Money is integer µCHF everywhere** (DB and API); the CSV export gives francs.
- **Cost**: tokens × price (CHF per 1M = µCHF per token). Prices come from `DEFAULT_PRICES`, the admin `model_prices` setting overrides them, and an unknown model is charged the highest price (`price_for`).
- **Credit**: included + grants (`POST /users/{id}/grant`, `ai_usage` rows with `feature='grant'`) − spent.
- **`plans.metered(...)`** wraps `/agent`, `/imslp_agent` and `/complete_score`:
  - 403 when the credit is used up (admins exempt);
  - a `token_limit` from the credit left caps the run;
  - usage is logged even when the run fails.
- **Run caps** (`agent._model_settings` / `_usage_limits`: `AI_MAX_OUTPUT_TOKENS` = 32768, keep it generous for thinking models; `AI_REQUEST_LIMIT`; `AI_TOTAL_TOKENS_LIMIT`):
  - a run over a cap answers "request too large";
  - an output cut off at the cap says so (`COMPLETE_CUT_OFF` → 502).
- **Storage** = the sum of the user's `upload` rows; `POST /pdf` answers 413 when over the limit.

## Auth (`app/users.py`)

- **Sessions**: JWT (pyjwt) + argon2. `get_current_user` reads the `access_token` cookie; `get_pdf_user` reads `Authorization: Bearer` (the `/api/pdf` proxy). No tokens in URLs.
- **Guessing**: `/token` is limited per address and, in `app/login_guard.py`, per account name.
- **Two-step login** (`app/totp.py`): admins turn it on from the account page; `/token` then needs `otp`. Lost authenticator: set `totp_enabled=false` in the `user` table.
- **Chat history** comes from the browser: `agent._parse_history` keeps only its text.
- **Signing key**: `JWT_SECRET_KEY` is required in production (`config.APP_ENV`); dev gets a random key.
- **Token fingerprints**: tokens carry `pwd_fp`, so a password change or reset signs out other sessions, and reset tokens need no DB table. Tokens with a `purpose` are never sessions.
- **Uniqueness**: usernames and emails are unique case-insensitively; a sign-up race answers 409.
- **Roles**: `get_admin_user` gates `/admin/*`. `get_verified_user` (403) gates what costs money or storage (the agents, `POST /pdf`); admins are exempt.
- **Email verification**: on iff `SMTP_HOST` is set. `app/email_utils.send_email` only logs without SMTP and sends from background tasks. `/forgot-password` always answers the same.
- **Demo**: `POST /demo-login` (1-day token, `role == "demo"`). `get_current_user` blocks every non-GET for that role.
  - Seed it with `python -m app.demo <ids>` or `--catalog` (Mutopia `CATALOG`). The deploy runs it with `--if-changed`, so editing `CATALOG` reseeds.
- **Rate limiting** (`app/rate_limit.py`, slowapi):
  - `rate_limit_key` uses the account for valid session JWTs, else `X-Client-IP` (sent by the SvelteKit `handleFetch`).
  - Limited endpoints need `request: Request` in their signature; don't remove it.
  - Uploads: `UPLOAD_RATE_LIMIT`, `MAX_SCORES_PER_USER`, `MAX_PDF_MB`, a `%PDF-` check, and the file must open in pypdfium2 within `MAX_PDF_PAGES`. Scores: `SCORE_RATE_LIMIT`.

## Uploads & storage (`app/uploads.py`, `app/file_helper.py`)

- **PDFium** is not thread-safe: every pypdfium2 call holds `app.pdfium_lock.PDFIUM_LOCK`, and pages, bitmaps and documents are closed explicitly under it.
- **Storage backend**: `file_helper` uses S3 when `S3_ENDPOINT` is set, else disk under `DATA_PATH`. PDFs stream with `Cache-Control: private, max-age=86400, immutable`.
- **Upload rows**: every `POST /pdf` records an `upload` row (owner, `<32 hex>.pdf`, size) first.
- **`pdf_path`**: a score's `pdf_path` must be empty, unchanged, or an upload of that user (`PDF_NAME_RE`; 422/404 otherwise).
- **Deletion**: `uploads.release` deletes a file once no score references it. That happens when its last score is deleted or swapped, through `DELETE /pdf/{name}` (409 while still in use), on account deletion, and through `sweep_orphans` (unattached after 24 h).
- **Thumbnails** (`app/thumbnails.py`): one grayscale PNG of page 1 per PDF, made by the TOC job or `python -m app.thumbnails backfill`, and deleted with the PDF.
- **Data export** (`app/export.py`, `GET /user/export`): a ZIP of `data.json` plus `pdfs/`, built in a `SpooledTemporaryFile`.

## Table of contents jobs (`app/sections.py`, `app/toc.py`)

One low-priority daemon worker thread with a bounded queue: `TOC_MAX_QUEUED_JOBS`=20, `TOC_MAX_QUEUED_PER_USER`=3. Rebuild answers 429 when the queue is full. A job whose score was deleted or given another PDF stores nothing. `toc.extract_sections` caps:

- renders at most `MAX_RENDER_PX`;
- skips pages over 200 in;
- scans `TOC_MAX_PAGES` (300), or `TOC_OUTLINE_MAX_PAGES` (1000) with a real outline;
- stops at `TOC_TIME_BUDGET_S`.

## DB (`app/db.py`)

- **Engines**: sync and async; `DATABASE_URL` is rewritten for asyncpg/aiosqlite.
- **pgbouncer**: `NullPool` and asyncpg `prepared_statement_cache_size=0`, because of pgbouncer's transaction mode.
- **Migrations**: Alembic owns the schema everywhere. `migrations/env.py` maps `db:5432` to `localhost:5432` outside containers.
- **Shared tables**: `Score`/`IMSLP` share `ScoreBase` and use `extend_existing=True`.
