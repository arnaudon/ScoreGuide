# app.models

SQLModel tables and pydantic models used by the backend and its migrations.

## Modules

| Module | Contents |
|---|---|
| `app.models.user` | `User` table: account, role (`user`, `admin`, `demo`), plan, music profile, preferences |
| `app.models.scores` | `Score` (library), `IMSLP` (catalogue copy), `ScoreSection` and `TocReport` (table of contents), `ScoreCreate` / `ScoreUpdate` request models and their text limits |
| `app.models.metadata` | The fixed vocabulary for genre and form, `Mixed` keys, and the normalizers every write goes through |
| `app.models.annotations` | Pencil marks and notes on score pages |
| `app.models.uploads` | Who uploaded each stored PDF, and its size |
| `app.models.usage` | `AIUsage`: one row per agent run or token grant, the source of truth for allowances |
| `app.models.settings` | `Setting` key/value table (models, model weights, plan limits, credentials) |
| `app.models.responses` | What the agent endpoints return |

## Checks

Tested with the backend: `backend/tests/models/`.
