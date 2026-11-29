"""AI credit in francs: costs priced per model instead of weighted tokens.

Every run's ``ai_usage.cost`` is recomputed from its input and output tokens
at Infomaniak's list prices (µCHF, millionths of a franc). Amounts that were
weighted tokens (top-ups, per-user allowances, the plans' included tokens)
are converted at what a weighted token was worth on the runs logged so far,
about 0.5 µCHF (14 Kimi K2.6 runs: 2.17M weighted tokens for CHF 1.07), so
nobody gains or loses credit. The ``model_weights`` setting goes away.

Revision ID: c2e4a6b8d0f1
Revises: b8d0f2a4c6e1
Create Date: 2026-11-29
"""

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c2e4a6b8d0f1"
down_revision: str | Sequence[str] | None = "b8d0f2a4c6e1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# CHF per 1M tokens (input, output) on 2026-11-29; copied, not imported, so
# the migration never changes with the app's table.
PRICES = {
    "infomaniak:google/gemma-4-31B-it": (0.20, 0.40),
    "infomaniak:mistralai/Ministral-3-14B-Instruct-2512": (0.30, 0.40),
    "infomaniak:moonshotai/Kimi-K2.6": (0.60, 3.00),
    "infomaniak:mistralai/Mistral-Small-4-119B-2603": (0.20, 0.75),
    "infomaniak:Qwen/Qwen3.5-397B-A17B-FP8": (0.80, 3.60),
    "infomaniak:swiss-ai/Apertus-v1.5-70B": (0.70, 2.50),
    "infomaniak:Qwen/Qwen3.8-27B-FP8": (0.40, 3.00),
}
DEAREST = (max(p[0] for p in PRICES.values()), max(p[1] for p in PRICES.values()))
MICRO_CHF_PER_WEIGHTED_TOKEN = 0.5


def _plan_limits(conn, convert) -> None:
    row = conn.execute(sa.text("SELECT value FROM setting WHERE key = 'plan_limits'")).first()
    if row is None:
        return
    try:
        limits = json.loads(row[0])
    except ValueError:
        return
    if not isinstance(limits, dict):
        return
    for plan in limits.values():
        if isinstance(plan, dict):
            convert(plan)
    conn.execute(
        sa.text("UPDATE setting SET value = :v WHERE key = 'plan_limits'"),
        {"v": json.dumps(limits)},
    )


def upgrade() -> None:
    conn = op.get_bind()
    runs = conn.execute(
        sa.text("SELECT id, model, input_tokens, output_tokens FROM ai_usage WHERE feature != 'grant'")
    ).fetchall()
    for run_id, model, input_tokens, output_tokens in runs:
        price_in, price_out = PRICES.get(model, DEAREST if model != "test" else (1, 1))
        conn.execute(
            sa.text("UPDATE ai_usage SET cost = :c WHERE id = :id"),
            {"c": round(input_tokens * price_in + output_tokens * price_out), "id": run_id},
        )
    rate = MICRO_CHF_PER_WEIGHTED_TOKEN
    conn.execute(
        sa.text("UPDATE ai_usage SET cost = ROUND(cost * :r) WHERE feature = 'grant'"), {"r": rate}
    )
    conn.execute(
        sa.text(
            'UPDATE "user" SET ai_allowance = ROUND(ai_allowance * :r) WHERE ai_allowance IS NOT NULL'
        ),
        {"r": rate},
    )

    def convert(plan: dict) -> None:
        tokens = plan.pop("ai_tokens", None)
        if isinstance(tokens, int | float):
            plan["ai_credit"] = round(tokens * rate)

    _plan_limits(conn, convert)
    conn.execute(sa.text("DELETE FROM setting WHERE key = 'model_weights'"))


def downgrade() -> None:
    conn = op.get_bind()
    conn.execute(
        sa.text("UPDATE ai_usage SET cost = input_tokens + output_tokens WHERE feature != 'grant'")
    )
    rate = MICRO_CHF_PER_WEIGHTED_TOKEN
    conn.execute(
        sa.text("UPDATE ai_usage SET cost = ROUND(cost / :r) WHERE feature = 'grant'"), {"r": rate}
    )
    conn.execute(
        sa.text(
            'UPDATE "user" SET ai_allowance = ROUND(ai_allowance / :r) WHERE ai_allowance IS NOT NULL'
        ),
        {"r": rate},
    )

    def convert(plan: dict) -> None:
        credit = plan.pop("ai_credit", None)
        if isinstance(credit, int | float):
            plan["ai_tokens"] = round(credit / rate)

    _plan_limits(conn, convert)
    conn.execute(sa.text("DELETE FROM setting WHERE key = 'model_prices'"))
