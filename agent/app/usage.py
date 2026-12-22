"""Token and estimated cost accounting, plus budget checks."""
import logging

from psycopg.errors import UndefinedColumn
from psycopg.types.json import Jsonb

from . import config as settings
from .config import BUDGET_HARD_LIMIT_USD, USER_DAILY_TOKEN_CAP
from .db import get_pool

log = logging.getLogger("outrivo.usage")


def estimate_cost(tokens_in: int, tokens_out: int, provider: str = "groq") -> float:
    """Estimate cost using the selected provider's configured per-million rates."""
    rates = {
        "groq": (settings.GROQ_PRICE_IN_PER_MTOK, settings.GROQ_PRICE_OUT_PER_MTOK),
        "openrouter": (settings.OPENROUTER_PRICE_IN_PER_MTOK, settings.OPENROUTER_PRICE_OUT_PER_MTOK),
    }
    price_in, price_out = rates.get(provider, (0, 0))
    return (tokens_in * price_in + tokens_out * price_out) / 1_000_000


def record_usage(user_id: str, thread_id: str | None, tokens_in: int, tokens_out: int,
                 model_usage: list[dict] | None = None) -> float:
    """One row per chat turn; preserve usage even when a provider failed over."""
    breakdown = model_usage or []
    cost = (
        sum(estimate_cost(r["tokens_in"], r["tokens_out"], r["provider"]) for r in breakdown)
        if model_usage is not None else estimate_cost(tokens_in, tokens_out, settings.PRIMARY_PROVIDER)
    )
    with get_pool().connection() as conn:
        try:
            conn.execute(
                """
                INSERT INTO usage_log (user_id, thread_id, tokens_in, tokens_out, cost_usd, model_usage)
                VALUES (%s, %s, %s, %s, %s, %s)
                """,
                (user_id, thread_id, tokens_in, tokens_out, cost, Jsonb(breakdown)),
            )
        except UndefinedColumn:
            # During rolling migration, keep aggregate token/cost logging working.
            log.warning("Run schema.sql to enable per-model usage details")
            conn.execute(
                """
                INSERT INTO usage_log (user_id, thread_id, tokens_in, tokens_out, cost_usd)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (user_id, thread_id, tokens_in, tokens_out, cost),
            )
    return cost


def check_budget(user_id: str) -> str | None:
    """Apply a configured positive spend cap and the per-user daily token cap."""
    with get_pool().connection() as conn:
        if BUDGET_HARD_LIMIT_USD > 0:
            spent = conn.execute("SELECT COALESCE(SUM(cost_usd), 0) AS spent FROM usage_log").fetchone()["spent"]
            if float(spent) >= BUDGET_HARD_LIMIT_USD:
                return "global_budget"
        today = conn.execute(
            """
            SELECT COALESCE(SUM(tokens_in + tokens_out), 0) AS tokens FROM usage_log
            WHERE user_id = %s AND created_at >= date_trunc('day', now())
            """,
            (user_id,),
        ).fetchone()["tokens"]
        if int(today) >= USER_DAILY_TOKEN_CAP:
            return "user_daily_cap"
    return None


def spend_summary() -> dict:
    """Totals for the admin dashboard (includes historical paid usage)."""
    with get_pool().connection() as conn:
        row = conn.execute(
            """
            SELECT COALESCE(SUM(cost_usd), 0) AS spent, COALESCE(SUM(tokens_in), 0) AS tokens_in,
                   COALESCE(SUM(tokens_out), 0) AS tokens_out, count(*) AS chats
            FROM usage_log
            """
        ).fetchone()
    return {
        "spent_usd": round(float(row["spent"]), 6),
        "limit_usd": BUDGET_HARD_LIMIT_USD,
        "tokens_in": int(row["tokens_in"]),
        "tokens_out": int(row["tokens_out"]),
        "chats": int(row["chats"]),
    }
