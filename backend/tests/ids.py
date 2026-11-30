"""Ids of committed rows, typed as ``int`` (SQLModel types them ``int | None``)."""

from typing import Any


def id_of(row: Any) -> int:
    """The id of a row that was saved."""
    assert row.id is not None
    return row.id
