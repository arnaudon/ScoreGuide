"""PDFium is not thread-safe: everything that uses it waits for PDFIUM_LOCK."""

import threading
from collections.abc import Callable

import pytest

from app import main, thumbnails, toc
from app.pdfium_lock import PDFIUM_LOCK
from tests.pdfs import PDF


@pytest.mark.parametrize("use", [main._check_pdf, thumbnails.render, toc.extract_sections])
def test_pdfium_users_wait_for_the_lock(use: Callable[[bytes], object]):
    thread = threading.Thread(target=use, args=(PDF,), daemon=True)
    with PDFIUM_LOCK:
        thread.start()
        thread.join(0.3)
        assert thread.is_alive()
    thread.join(10)
    assert not thread.is_alive()
    assert not PDFIUM_LOCK.locked()


def test_every_pdfium_call_of_a_toc_job_holds_the_lock(monkeypatch):
    unlocked: list[str] = []

    def spy(owner: type, name: str) -> None:
        real = getattr(owner, name)

        def call(*args, **kwargs):
            if not PDFIUM_LOCK.locked():
                unlocked.append(f"{owner.__name__}.{name}")
            return real(*args, **kwargs)

        monkeypatch.setattr(owner, name, call)

    for name in ("__init__", "__len__", "__getitem__", "close"):
        spy(toc.pdfium.PdfDocument, name)
    for name in ("render", "get_textpage", "get_size", "get_objects", "close"):
        spy(toc.pdfium.PdfPage, name)
    spy(toc.pdfium.PdfBitmap, "close")
    toc.extract_sections(PDF)
    assert thumbnails.render(PDF)
    assert unlocked == []
