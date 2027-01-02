"""Check what the IMSLP assistant writes against the works it attaches.

The app shows the attached works in a table, straight from the catalogue. Models
still write details from memory next to it (a wrong year or key, a sonata that
isn't in the table), so a sentence is kept only when its numbers and keys can be
found in those works: a missing sentence is better than a wrong one.
"""

import re
from collections.abc import Collection

from app.models.scores import IMSLP
from app.score_links import catalogue_numbers, normalize

# A line of a list or of a Markdown table: it only repeats the table.
_LIST_LINE = re.compile(r"\s*(?:[-*•–|]\s*\S|\d+[.)]\s)")
_SENTENCE_END = re.compile(r"(?<=[.!?…])\s+(?=[^\W\d_a-z]|[«\"“¿¡*])")
# "1,234" or "1 234" is one number.
_THOUSANDS = re.compile(r"(?<=\d)[,.'’\s](?=\d{3}(?!\d))")
_NUMBER = re.compile(r"(?<![a-z0-9])(\d+)[a-z]?(?![a-z0-9])")
_FOUR_HANDS = re.compile(r"\b4 (?:hands?|mains|hande|handen|handig|mani)\b")
# "B flat major"; other languages are not translated, only recognised as a key.
_KEY = re.compile(r"\b([a-h])(?: (flat|sharp))? (major|minor)\b")
_MODE = re.compile(r"\b(?:major|minor|majeur|mineur|dur|moll|maggiore|minore)\b")


def _numbers(text: str) -> set[str]:
    plain = normalize(_THOUSANDS.sub("", text))
    return set(_NUMBER.findall(_FOUR_HANDS.sub(" ", plain)))


def _plain_key(text: str) -> str:
    return normalize(text.replace("♭", "-flat").replace("♯", "-sharp"))


def _facts(work: IMSLP) -> str:
    """What the catalogue states of a work, as one text."""
    year = str(work.year) if work.year else ""
    parts = (work.title, work.catalogue, work.composer, work.key, work.instrumentation, year)
    return " | ".join(parts)


def _cited(sentence: str, works: list[IMSLP]) -> list[IMSLP] | None:
    """The works whose catalogue number the sentence gives ([] when it gives
    none); None when a number belongs to no attached work."""
    found: list[IMSLP] = []
    for prefix, number, sub in catalogue_numbers(normalize(sentence)):
        owners = [
            w
            for w in works
            if any(
                (p, n) == (prefix, number) and (not sub or not s or s == sub)
                for p, n, s in catalogue_numbers(normalize(_facts(w)))
            )
        ]
        if not owners:
            return None
        found += owners
    return found


def _supported(sentence: str, works: list[IMSLP], known: set[str], question: str) -> bool:
    cited = _cited(sentence, works)
    if cited is None:
        return False
    # A sentence about given works is checked against those alone: another
    # work's year must not pass for theirs.
    about = [_facts(w) for w in (cited or works)]
    if _numbers(sentence) - known - _numbers(" | ".join(about)):
        return False
    plain = _plain_key(sentence)
    if not _MODE.search(plain) or (not cited and _MODE.search(_plain_key(question))):
        return True
    keys = _KEY.findall(plain)
    stated = set(_KEY.findall(" | ".join(_plain_key(a) for a in about)))
    return len(keys) == len(_MODE.findall(plain)) and set(keys) <= stated


def check(
    text: str, works: list[IMSLP], question: str, counts: Collection[int]
) -> tuple[str, list[str]]:
    """The text without its lists and unsupported sentences, and those sentences.

    ``counts`` are numbers the text may give besides the works' own: how many
    were found, attached or owned.
    """
    known = {str(c) for c in counts} | _numbers(question)
    kept: list[str] = []
    dropped: list[str] = []
    for line in text.splitlines():
        if _LIST_LINE.match(line):
            continue
        sentences = [s for s in _SENTENCE_END.split(line) if s.strip()]
        good: list[str] = []
        for sentence in sentences:
            fine = _supported(sentence, works, known, question)
            (good if fine else dropped).append(sentence.strip())
        if good:
            kept.append(" ".join(good))
    return "\n\n".join(kept), dropped
