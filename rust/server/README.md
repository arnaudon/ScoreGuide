# Backend in Rust, with Python behind it (trial)

A server that takes every backend request. It answers these itself, on the same
Postgres database, and passes the rest to the Python backend:

- `GET /scores`, `GET /scores/{id}`, `POST /scores/{id}/play`, `PUT /scores/{id}/favorite`
- reading, adding, changing and deleting annotations

It also passes on any of these that isn't plainly valid (bad token, id or body) and
an account's first request of the day, so errors and statistics stay in Python.
Nothing deployed uses it.

```bash
DATABASE_URL=postgresql://... JWT_SECRET_KEY=... PYTHON_URL=http://127.0.0.1:8001 PORT=8000 \
  cargo run --release
```

pgbouncer must allow prepared statements in transaction mode (`max_prepared_statements` above 0).

## Same answers

`parity.py` sends 130 requests (valid, invalid, unauthorized) to Python alone and to Rust with
Python behind it, each on its own copy of the database, and compares status, body and main
headers: no difference. The database contents compared equal afterwards too. With Python stopped,
Rust answered 52 of the 130 by itself.

Known gaps: `HEAD` requests, and bodies over 8 MB (refused).

## Speed and memory (cloud container, not the VPS)

One client, library of 200 scores, through pgbouncer:

| | Python | Rust |
|---|---|---|
| Library (1 MB of JSON) | 33.3 ms | 4.0 ms |
| One score | 4.7 ms | 0.5 ms |
| Request passed on to Python | 3.3 ms | 4.8 ms |
| Memory at start | 222 MB | 6 MB |
| Memory after the test | 300 MB | 21 MB |

Python must keep running behind it, so total memory goes up slightly, not down.
In Python, writing the library's JSON with pydantic directly takes 15.8 ms instead of 33.3 ms.
