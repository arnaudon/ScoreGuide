"""What the IMSLP assistant writes has to match the works it attaches."""

import pytest

from app.imslp_answer import check
from app.models.scores import IMSLP


def _work(title: str, catalogue: str, key: str, year: int, scoring: str = "piano") -> IMSLP:
    return IMSLP(
        title=title, composer="Schubert, Franz", catalogue=catalogue, key=key, year=year,
        instrumentation=scoring, permlink=title,
    )  # fmt: skip


WORKS = [
    _work("Piano Sonata in C major, D.613", "D.613", "C major", 1818),
    _work("Piano Sonata in C minor, D.958", "D.958", "C minor", 1828),
    _work("Piano Sonata in B-flat major, D.960", "D.960", "B♭ major", 1828),
]


@pytest.mark.parametrize(
    "sentence",
    [
        "Voici les 3 sonates de Schubert.",
        "Elles datent de 1818 à 1828.",
        "La D.960 (1828) est la dernière.",
        "D. 960 is in B-flat major.",
        "The sonata in B♭ major is the last one.",
        "Les 1 234 autres œuvres ne sont pas affichées.",
        "Les sonates pour piano à 4 mains n'y sont pas.",
        "Aucune n'est dans votre bibliothèque.",
    ],
)
def test_supported_sentences_stay(sentence):
    assert check(sentence, WORKS, "toutes les sonates", {3, 1234}) == (sentence, [])


@pytest.mark.parametrize(
    "sentence",
    [
        "Il reste 15 sonates.",  # a count nobody gave
        "La D.575 manque aussi.",  # not attached
        "La D.613 date de 1828.",  # another work's year
        "The D.613 is in B major.",  # wrong key
        "The D.613 is in C minor.",  # another work's key
        "La D.613 est en si majeur.",  # a key that can't be checked
    ],
)
def test_unsupported_sentences_go(sentence):
    text = f"Voici les sonates. {sentence} Bonne lecture !"
    checked = check(text, WORKS, "toutes les sonates", {3})
    assert checked == ("Voici les sonates. Bonne lecture !", [sentence])


def test_lists_go_and_the_question_counts():
    """The user's real case: a list written from memory above the right table."""
    text = (
        "Voici celles qui manquent :\n\n- Piano Sonata in B major, D.613 (1817)\n"
        "1. Piano Sonata, D.958\n| D.960 | 1828 |\n\nSeules les sonates pour piano sont retenues."
    )
    assert check(text, WORKS, "", set()) == (
        "Voici celles qui manquent :\n\nSeules les sonates pour piano sont retenues.",
        [],
    )
    asked = "sonates en la mineur avant 1830"
    assert check("Voici les sonates en la mineur avant 1830.", WORKS, asked, set())[1] == []
