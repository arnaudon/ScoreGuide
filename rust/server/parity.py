"""Send the same requests to two backends and compare their answers.

Each needs its own copy of the same database, seeded by ``seed``:

    DATABASE_URL=... python parity.py seed <scores>     # once per copy
    python parity.py compare http://python:8000 http://rust:8000

Needs JWT_SECRET_KEY, and ``backend`` on PYTHONPATH for ``seed``.
"""

import contextlib
import hashlib
import json
import os
import re
import sys
from datetime import UTC, datetime, timedelta

import httpx
import jwt

KEY = os.environ["JWT_SECRET_KEY"]
TIME = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{6})?")
HEADERS = ("content-type", "www-authenticate")


# ruff: noqa: E501


def token(sub="ana", key=KEY, hours=1, **claims):
    exp = datetime.now(UTC) + timedelta(hours=hours)
    return jwt.encode({"sub": sub, "exp": exp, **claims}, key, algorithm="HS256")


def seed(n: int) -> None:
    from sqlmodel import Session, select

    from app.db import engine
    from app.models.annotations import Annotation
    from app.models.scores import Score
    from app.models.user import User

    text = "## History\nÉcrite à Paris — « un chef-d'œuvre ». " * 40
    with Session(engine) as s:
        for name, role in (("ana", "user"), ("bob", "user"), ("demo", "demo"), ("root", "admin")):
            s.add(User(username=name, email=f"{name}@example.org", role=role, password=f"h-{name}"))
        s.commit()
        ids = {u.username: u.id for u in s.exec(select(User)).all()}
        for i in range(n + 6):
            owner = "ana" if i < n else ("bob", "demo", "root")[i % 3]
            played = datetime(2026, 1, 2, 3, 4, 5, (i % 3) * 1000) if i % 2 else None
            s.add(
                Score(
                    title=f"Prélude n° {i}", composer="Chopin", user_id=ids[owner],
                    last_played_at=played, long_description=text, long_description_fr=text,
                    imslp_id=i if i % 4 else None,
                )
            )  # fmt: skip
            s.commit()  # one by one: the enums are plain text columns in Postgres
        for i in range(30):
            s.add(Annotation(score_id=1, user_id=ids["ana"], page=i % 3 + 1, kind="text",
                             data={"kind": "text", "x": 0.1, "y": 1.0, "text": "à", "color": "#2563eb"}))  # fmt: skip
        s.commit()
        print("user ids", ids)


def cases():
    fp = {n: hashlib.sha256(f"h-{n}".encode()).hexdigest()[:16] for n in ("ana", "bob")}
    ana = token(pwd_fp=fp["ana"], role="user")
    ink = {"kind": "ink", "points": [[0, 0.25], [1e-7, 1]]}
    note = {"kind": "text", "x": 0.5, "y": 0, "text": 'Doigté 3–1 \U0001f3b9 "q"'}
    good = {"page": 2, "data": ink}
    A = "/scores/1/annotations"
    # Who may read
    for name, tok in {
        "fingerprint": ana, "old token": token(), "bob": token("bob"), "admin": token("root"),
        "demo": token("demo"), "nobody": token("zoe"), "wrong key": token(key="x" * 40),
        "expired": token(hours=-1), "reset link": token(purpose="password_reset"),
        "password changed": token(pwd_fp="0" * 16), "garbage": "abc", "no sub": token(sub=None),
        "number sub": token(sub=5), "missing": None, "same day again": ana,
    }.items():  # fmt: skip
        for path in ("/scores", "/scores/1"):
            yield f"{name} {path}", "GET", path, tok, {}
    for path in ("/scores/0", "/scores/999999", "/scores/abc", "/scores/99999999999999", "/scores/-1",
                 "/scores/", "/scores/%31", "/health", "/user", "/is_admin", "/nope", "/openapi.json",
                 "/scores/1/sections", "/scores/1/thumbnail", "/scores/1/completion", A,
                 "/scores/2/annotations", "/scores/999999/annotations"):  # fmt: skip
        yield path, "GET", path, ana, {}
    # Plays and favourites
    for sid in ("1", "1", "2", "3", "999999", "x"):
        yield f"play {sid}", "POST", f"/scores/{sid}/play", ana, {}
    yield "play demo", "POST", "/scores/1/play", token("demo"), {}
    for body in ({"favorite": True}, {"favorite": False}, {"favorite": "yes"}, {"favorite": 1}, {},
                 {"favorite": None}, [], {"favorite": True, "more": 1}):  # fmt: skip
        yield f"favorite {body}", "PUT", "/scores/2/favorite", ana, {"json": body}
    yield (
        "favorite not json",
        "PUT",
        "/scores/2/favorite",
        ana,
        {"content": b"{", "headers": {"content-type": "application/json"}},
    )
    yield "favorite no type", "PUT", "/scores/2/favorite", ana, {"content": b'{"favorite":true}'}
    yield (
        "favorite not mine",
        "PUT",
        "/scores/2/favorite",
        token("bob"),
        {"json": {"favorite": True}},
    )
    # Annotations
    marks = [
        ink, note, {**ink, "color": "#ABCDEF", "width": 0.05}, {**ink, "width": 0}, {**ink, "width": 0.051},
        {**ink, "points": []}, {**ink, "points": [[0, 1.01]]}, {**ink, "points": [[0, 1, 2]]},
        {**ink, "points": [["0.5", 1]]}, {**ink, "points": [[0.1, 0.2]] * 5000},
        {**ink, "points": [[0.1, 0.2]] * 5001}, {**ink, "color": "red"}, {**ink, "color": "#12345\n"},
        {**note, "text": ""}, {**note, "text": "é" * 2000}, {**note, "text": "é" * 2001},
        {**note, "text": "\u0001\u2028\u007f</script>"}, {**note, "extra": 1}, {**note, "x": -0.0}, {**note, "x": True},
        {"kind": "blob"}, {"points": [[0, 0]]}, None, {**note, "x": 0.1 + 0.2},
    ]  # fmt: skip
    for i, mark in enumerate(marks):
        yield f"add mark {i}", "POST", A, ana, {"json": {"page": 1, "data": mark}}
    for page in (0, 1, 100_000, 100_001, "3", 3.0, 3.5, None):
        yield f"add page {page!r}", "POST", A, ana, {"json": {"page": page, "data": note}}
    yield "add nowhere", "POST", "/scores/999999/annotations", ana, {"json": good}
    yield "add demo", "POST", A, token("demo"), {"json": good}
    yield "list", "GET", A, ana, {}
    for aid, tok in (("1", ana), ("2", token("bob")), ("999999", ana), ("x", ana)):
        yield f"update {aid}", "PUT", f"{A}/{aid}", tok, {"json": good}
    yield "update wrong score", "PUT", "/scores/2/annotations/1", ana, {"json": good}
    yield "update invalid", "PUT", f"{A}/1", ana, {"json": {"page": 0, "data": ink}}
    for aid in ("3", "3", "x"):
        yield f"delete {aid}", "DELETE", f"{A}/{aid}", ana, {}
    for query in ("?page=2", "?page=x", "?page=", "?page=2&page=3", "?other=1", ""):
        yield f"clear {query}", "DELETE", A + query, ana, {}
        yield f"list after clear {query}", "GET", A, ana, {}
    yield "clear demo", "DELETE", A, token("demo"), {}
    # Python's own writes, through the proxy
    yield "edit", "PUT", "/scores/3", ana, {"json": {"title": "Étude", "key": "c minor"}}
    yield "add score", "POST", "/scores", ana, {"json": {"title": "New", "composer": "Bach"}}
    yield "delete score", "DELETE", "/scores/4", ana, {}
    yield "cors", "GET", "/scores/1", ana, {"headers": {"Origin": "http://localhost:3000"}}
    yield (
        "preflight",
        "OPTIONS",
        "/scores/1",
        None,
        {"headers": {"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"}},
    )
    yield "patch", "PATCH", "/scores/1", ana, {}
    yield "all scores at the end", "GET", "/scores", ana, {}


def answer(client, method, path, tok, kwargs):
    kwargs = dict(kwargs)
    headers = {**kwargs.pop("headers", {}), "X-Client-IP": "192.0.2.1"}
    if tok:
        headers["Authorization"] = f"Bearer {tok}"
    r = client.request(method, path, headers=headers, **kwargs)
    # Times differ by the moment between two runs; keep the old ones' values.
    today = datetime.now(UTC).date().isoformat()
    body = TIME.sub(lambda m: "NOW" if m[0].startswith(today) else m[0], r.text)
    with contextlib.suppress(ValueError):
        data = json.loads(body)
        if path == "/scores" and isinstance(data, list):
            data.sort(key=lambda score: score["id"])  # the query sets no order
        # Python's key order changes from one start to the next.
        body = json.dumps(data, sort_keys=True)
    # axum adds Allow to what it passes on; it only means something on a 405.
    allow = r.headers.get("allow") if r.status_code == 405 else None
    return r.status_code, {h: r.headers.get(h) for h in HEADERS}, allow, body


def compare(left: str, right: str) -> int:
    bad = total = 0
    with (
        httpx.Client(base_url=left, trust_env=False) as a,
        httpx.Client(base_url=right, trust_env=False) as b,
    ):
        for name, *request in cases():
            total += 1
            x, y = answer(a, *request), answer(b, *request)
            if x != y:
                bad += 1
                print(f"DIFFERENT {name}\n  {str(x)[:400]}\n  {str(y)[:400]}")
    print(f"{total} requests, {bad} different")
    return bad


if __name__ == "__main__":
    if sys.argv[1] == "seed":
        seed(int(sys.argv[2]))
    else:
        sys.exit(1 if compare(*sys.argv[2:4]) else 0)
