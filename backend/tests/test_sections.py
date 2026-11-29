"""Tests for the score table-of-contents endpoints (app/sections.py)."""

import threading

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlmodel import Session, select

from app import sections
from app.models.scores import Score, Scores, ScoreSection
from app.models.user import User
from app.rate_limit import limiter
from app.toc import DetectedSection
from tests.ids import id_of

PNG = b"\x89PNG\r\n\x1a\nfake"
# Captured before conftest's autouse fixture stubs it out for other tests.
REAL_GENERATE = sections.generate_sections


@pytest.fixture(autouse=True)
def _isolate(monkeypatch, data_path):
    """Local storage in a temp dir, no rate limiting, clean job registry."""
    monkeypatch.setattr(sections, "generate_sections", REAL_GENERATE)
    (data_path / "real_score.pdf").write_bytes(b"%PDF-1.4 fake")
    limiter.enabled = False
    sections._jobs.clear()
    yield
    limiter.enabled = True
    sections._jobs.clear()


def _score(test_scores: Scores) -> Score:
    return test_scores.scores[0]  # pdf_path="real_score.pdf"


def _fake_extract(monkeypatch, result):
    calls = []

    def fake(data):
        calls.append(data)
        if isinstance(result, Exception):
            raise result
        return result

    monkeypatch.setattr(sections, "extract_sections", fake)
    return calls


def test_sections_empty(client: TestClient, test_scores: Scores):
    response = client.get(f"/scores/{_score(test_scores).id}/sections")
    assert response.status_code == 200
    assert response.json() == {
        "status": "none",
        "sections": [],
        "confidence": None,
        "version": None,
        "latest_version": sections.TOC_VERSION,
    }


def test_generate_and_fetch(client: TestClient, test_scores: Scores, monkeypatch):
    """Generation stores sections + incipits; regenerating replaces them."""
    score_id = id_of(_score(test_scores))
    calls = _fake_extract(
        monkeypatch,
        [
            DetectedSection(title="Allegro", page=1, source="ocr", incipit_png=PNG),
            DetectedSection(title="Adagio", page=5, source="ocr", level=1),
        ],
    )
    response = client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    assert response.status_code == 202
    assert response.json()["status"] == "running"
    assert calls == [b"%PDF-1.4 fake"]  # background task ran after the response

    data = client.get(f"/scores/{score_id}/sections").json()
    assert data["status"] == "ready"
    assert data["version"] == data["latest_version"] == sections.TOC_VERSION
    assert data["confidence"] == "medium"  # two OCR'd headings
    assert [(s["title"], s["page"], s["position"], s["level"]) for s in data["sections"]] == [
        ("Allegro", 1, 0, 0),
        ("Adagio", 5, 1, 1),
    ]
    first, second = data["sections"]
    assert first["incipit_path"].startswith(f"incipits/{score_id}/")
    assert second["incipit_path"] == ""

    incipit = client.get(f"/scores/{score_id}/sections/{first['id']}/incipit")
    assert incipit.status_code == 200
    assert incipit.headers["content-type"] == "image/png"
    assert incipit.content == PNG
    assert client.get(f"/scores/{score_id}/sections/{second['id']}/incipit").status_code == 404

    # Regenerate: old rows and images are replaced.
    _fake_extract(monkeypatch, [DetectedSection(title="Presto", page=2, source="text")])
    client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    data = client.get(f"/scores/{score_id}/sections").json()
    assert [s["title"] for s in data["sections"]] == ["Presto"]
    assert client.get(f"/scores/{score_id}/sections/{first['id']}/incipit").status_code == 404


def test_generate_failure_reports_error(client: TestClient, test_scores: Scores, monkeypatch):
    score_id = id_of(_score(test_scores))
    _fake_extract(monkeypatch, RuntimeError("boom"))
    client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    assert client.get(f"/scores/{score_id}/sections").json()["status"] == "error"


def test_generate_while_running_does_not_queue_twice(
    client: TestClient, test_scores: Scores, monkeypatch
):
    score_id = id_of(_score(test_scores))
    calls = _fake_extract(monkeypatch, [])
    sections._jobs[score_id] = "running"
    response = client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    assert response.status_code == 202
    assert calls == []
    assert client.get(f"/scores/{score_id}/sections").json()["status"] == "running"


def test_generate_requires_pdf(client: TestClient, session: Session, test_user: User):
    score = Score(title="t", composer="c", pdf_path="", user_id=test_user.id)
    session.add(score)
    session.commit()
    session.refresh(score)
    assert client.post(f"/scores/{score.id}/sections/generate").status_code == 400


def test_other_users_scores_are_hidden(client: TestClient, session: Session):
    other = User(username="other", password="x")
    session.add(other)
    session.commit()
    session.refresh(other)
    score = Score(title="t", composer="c", pdf_path="x.pdf", user_id=other.id)
    session.add(score)
    session.commit()
    session.refresh(score)
    sec = ScoreSection(score_id=score.id, title="s", page=1, incipit_path="incipits/x.png")  # type: ignore[arg-type]
    session.add(sec)
    session.commit()
    session.refresh(sec)

    assert client.get(f"/scores/{score.id}/sections").status_code == 404
    assert client.post(f"/scores/{score.id}/sections/generate").status_code == 404
    assert client.get(f"/scores/{score.id}/sections/{sec.id}/incipit").status_code == 404


def test_incipit_wrong_score_or_missing_file(
    client: TestClient, session: Session, test_scores: Scores
):
    score_a, score_b = test_scores.scores[0], test_scores.scores[1]
    sec = ScoreSection(score_id=score_a.id, title="s", page=1, incipit_path="incipits/gone.png")  # type: ignore[arg-type]
    session.add(sec)
    session.commit()
    session.refresh(sec)
    # Section belongs to another score than the one in the URL.
    assert client.get(f"/scores/{score_b.id}/sections/{sec.id}/incipit").status_code == 404
    # File missing from storage.
    assert client.get(f"/scores/{score_a.id}/sections/{sec.id}/incipit").status_code == 404


def test_delete_score_removes_sections(
    client: TestClient, session: Session, test_scores: Scores, monkeypatch, data_path
):
    score_id = id_of(_score(test_scores))
    _fake_extract(
        monkeypatch, [DetectedSection(title="Allegro", page=1, source="ocr", incipit_png=PNG)]
    )
    client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    stored = list((data_path / "incipits" / str(score_id)).iterdir())
    assert len(stored) == 1

    assert client.delete(f"/scores/{score_id}").status_code == 200
    session.expire_all()
    assert session.exec(select(ScoreSection).where(ScoreSection.score_id == score_id)).all() == []
    assert not stored[0].exists()


def test_swapping_the_pdf_drops_the_old_toc_and_builds_the_new(
    client: TestClient, session: Session, test_scores: Scores, monkeypatch, data_path, uploaded
):
    score_id = id_of(_score(test_scores))
    calls = _fake_extract(
        monkeypatch, [DetectedSection(title="Allegro", page=1, source="ocr", incipit_png=PNG)]
    )
    client.post(f"/scores/{score_id}/sections/generate")
    sections.wait_idle()
    [old_image] = list((data_path / "incipits" / str(score_id)).iterdir())

    _fake_extract(monkeypatch, [])
    new_pdf = uploaded()
    assert client.put(f"/scores/{score_id}", json={"pdf_path": new_pdf}).status_code == 200
    # The old table of contents and its images go at once, before the new job runs.
    assert not old_image.exists()
    sections.wait_idle()
    session.expire_all()
    assert session.exec(select(ScoreSection).where(ScoreSection.score_id == score_id)).all() == []
    assert len(calls) == 1


def test_rescheduling_follows_the_scores_current_pdf(
    client: TestClient, session: Session, test_user: User, monkeypatch, data_path
):
    """A waiting job is pointed at the new PDF; a running job on the old PDF
    gets a new job queued after it."""
    (data_path / "other.pdf").write_bytes(b"%PDF-1.4 other")
    started, release, calls = _blocking_extract(monkeypatch)
    first, second = _scores(session, test_user, 2)
    assert sections.schedule_generation(first, session)
    assert started.wait(10)
    assert sections.schedule_generation(second, session)
    second.pdf_path = "other.pdf"
    assert sections.schedule_generation(second, session)
    assert [job.pdf_path for job in sections._queue] == ["other.pdf"]

    first.pdf_path = "other.pdf"
    assert sections.schedule_generation(first, session)  # running on real_score.pdf
    assert [job.score_id for job in sections._queue] == [second.id, first.id]
    first.pdf_path = "real_score.pdf"
    assert sections.schedule_generation(first, session)  # already queued: updated
    assert sections._queue[-1].pdf_path == "real_score.pdf"
    release.set()
    assert sections.wait_idle()
    assert len(calls) == 3


def test_creating_a_score_with_a_pdf_builds_its_toc(client: TestClient, monkeypatch, uploaded):
    """Uploading = POST /scores with a pdf_path: the TOC is built right away."""
    new = uploaded(b"%PDF-1.4 new")
    calls = _fake_extract(monkeypatch, [DetectedSection(title="Allegro", page=1, source="ocr")])

    created = client.post("/scores", json={"title": "t", "composer": "c", "pdf_path": new})
    sections.wait_idle()
    assert created.status_code == 200
    assert calls == [b"%PDF-1.4 new"]
    toc = client.get(f"/scores/{created.json()['id']}/sections").json()
    assert toc["status"] == "ready"
    assert [s["title"] for s in toc["sections"]] == ["Allegro"]

    # No PDF → nothing to build.
    bare = client.post("/scores", json={"title": "t", "composer": "c"})
    sections.wait_idle()
    assert len(calls) == 1
    assert client.get(f"/scores/{bare.json()['id']}/sections").json()["status"] == "none"


def _secs(*sources: str, version: int = 1) -> list[ScoreSection]:
    return [ScoreSection(score_id=1, source=src, version=version) for src in sources]


def test_confidence_from_sources():
    """Bookmarks and text are trusted, OCR mostly, layout-only starts little."""
    assert sections.toc_confidence([]) is None
    assert sections.toc_confidence(_secs("outline", "text", "text")) == "high"
    assert sections.toc_confidence(_secs("ocr", "ocr", "text")) == "medium"
    assert sections.toc_confidence(_secs("layout", "layout", "ocr")) == "low"
    assert sections.toc_confidence(_secs("unknown")) == "low"


def test_outdated_version_is_reported(client: TestClient, session: Session, test_scores: Scores):
    """Entries built by an older detector report their version for a rebuild prompt."""
    score_id = id_of(_score(test_scores))
    session.add(ScoreSection(score_id=score_id, title="Old", page=1, source="text", version=0))
    session.commit()
    data = client.get(f"/scores/{score_id}/sections").json()
    assert data["version"] == 0
    assert data["latest_version"] == sections.TOC_VERSION
    assert data["confidence"] == "high"


def _blocking_extract(monkeypatch):
    """extract_sections that waits for ``release``; ``started`` is set on the first call."""
    started, release = threading.Event(), threading.Event()
    calls = []

    def fake(data):
        calls.append(data)
        started.set()
        assert release.wait(10)
        return []

    monkeypatch.setattr(sections, "extract_sections", fake)
    return started, release, calls


def _scores(session: Session, user: User, n: int) -> list[Score]:
    made = [
        Score(title=f"q{i}", composer="c", pdf_path="real_score.pdf", user_id=user.id)
        for i in range(n)
    ]
    session.add_all(made)
    session.commit()
    for score in made:
        session.refresh(score)
    return made


def test_jobs_run_on_one_worker_without_blocking_requests(
    client: TestClient, session: Session, test_user: User, monkeypatch
):
    """Requests only enqueue: they answer while a job runs, and a score queued
    twice runs once."""
    started, release, calls = _blocking_extract(monkeypatch)
    first, second = _scores(session, test_user, 2)
    assert client.post(f"/scores/{first.id}/sections/generate").status_code == 202
    assert started.wait(10)
    # The worker is busy: requests still get answers right away.
    assert client.post(f"/scores/{second.id}/sections/generate").status_code == 202
    assert client.post(f"/scores/{second.id}/sections/generate").status_code == 202
    assert client.get(f"/scores/{second.id}/sections").json()["status"] == "running"
    assert sections.wait_idle(0.05) is False
    release.set()
    assert sections.wait_idle()
    assert len(calls) == 2
    assert client.get(f"/scores/{second.id}/sections").json()["status"] == "none"


def test_queue_caps_skip_jobs(client: TestClient, session: Session, test_user: User, monkeypatch):
    """Past the per-user (or total) cap a job is skipped: Rebuild says so with a
    429, a new score is still created."""
    started, release, calls = _blocking_extract(monkeypatch)
    monkeypatch.setattr(sections, "MAX_QUEUED_PER_USER", 2)
    scores = _scores(session, test_user, 3)
    for score in scores[:2]:
        assert client.post(f"/scores/{score.id}/sections/generate").status_code == 202
    assert started.wait(10)
    resp = client.post(f"/scores/{scores[2].id}/sections/generate")
    assert resp.status_code == 429
    assert client.get(f"/scores/{scores[2].id}/sections").json()["status"] == "none"
    created = client.post("/scores", json={"title": "t", "composer": "c"})
    assert created.status_code == 200

    # Another user is held by the total cap.
    other = User(username="other2", password="x")
    session.add(other)
    session.commit()
    session.refresh(other)
    [theirs] = _scores(session, other, 1)
    monkeypatch.setattr(sections, "MAX_QUEUED_JOBS", 1)
    assert sections.schedule_generation(theirs, session) is False
    assert sections.schedule_generation(Score(title="t", composer="c"), session) is False
    release.set()
    assert sections.wait_idle()
    assert len(calls) == 2


def test_job_for_a_deleted_or_changed_score_stores_nothing(
    client: TestClient, session: Session, test_user: User, monkeypatch, data_path
):
    (data_path / "other.pdf").write_bytes(b"%PDF-1.4 other")
    _fake_extract(monkeypatch, [DetectedSection(title="Allegro", page=1, source="ocr")])
    [score] = _scores(session, test_user, 1)
    engine = session.get_bind()
    assert isinstance(engine, Engine)
    sections.generate_sections(id_of(score), "other.pdf", engine)  # the score moved on
    sections.generate_sections(999999, "real_score.pdf", engine)  # deleted
    assert session.exec(select(ScoreSection)).all() == []
    assert sections._jobs == {}
