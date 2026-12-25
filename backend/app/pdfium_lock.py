"""One lock for every PDFium call.

PDFium is not thread-safe, and pypdfium2 releases the GIL while calling it. The
table-of-contents worker and the upload requests both use it: overlapping calls
can corrupt its state, after which it refuses valid PDFs until a restart.

Hold ``PDFIUM_LOCK`` from opening to closing a page, bitmap or document, and
close them explicitly: left to the garbage collector, they are freed without the
lock. Release it for slow work that isn't PDFium's (OCR, numpy, PNG encoding),
as uploads wait for it. It is not reentrant.
"""

import threading

PDFIUM_LOCK = threading.Lock()
