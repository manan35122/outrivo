"""Long-term memory per user_id.

Every query MUST filter by user_id so users never see each other's data.
Only a short allow-list of business facts is ever stored (see ALLOWED_KEYS), and values that
look like secrets, card numbers or contact details are dropped before saving.
"""

import json
import re

from .db import get_pool
from .safety import contains_secret, looks_like_injection, SECRET_IN_TEXT

ALLOWED_KEYS = ("name", "business", "offer", "target_market", "location", "tone", "preferences", "goals")
MAX_VALUE_CHARS = 200
MAX_KEYS_PER_USER = 20

_EMAIL_OR_PHONE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s().-]{8,}\d")


def load_memories(user_id: str) -> dict[str, str]:
    with get_pool().connection() as conn:
        rows = conn.execute(
            "SELECT key, value FROM user_memories WHERE user_id = %s", (user_id,)
        ).fetchall()
    return parse_facts(json.dumps({r["key"]: r["value"] for r in rows}))


def save_memory(user_id: str, key: str, value: str) -> None:
    with get_pool().connection() as conn:
        conn.execute(
            """
            INSERT INTO user_memories (user_id, key, value)
            VALUES (%s, %s, %s)
            ON CONFLICT (user_id, key)
            DO UPDATE SET value = EXCLUDED.value, updated_at = now()
            """,
            (user_id, key, value),
        )


def parse_facts(raw: str) -> dict[str, str]:
    """Pull the first JSON object out of a model reply and keep only safe, allowed facts."""
    start, end = raw.find("{"), raw.rfind("}")
    if start == -1 or end <= start:
        return {}
    try:
        data = json.loads(raw[start : end + 1])
    except ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    facts: dict[str, str] = {}
    for key, value in data.items():
        key = str(key).strip().lower()
        if key not in ALLOWED_KEYS:
            continue
        if isinstance(value, list):
            value = ", ".join(str(v) for v in value)
        if not isinstance(value, (str, int, float)):
            continue
        value = str(value).strip()
        if not value or contains_secret(value) or _EMAIL_OR_PHONE.search(value) or looks_like_injection(value):
            continue
        facts[key] = value[:MAX_VALUE_CHARS]
    return facts


def save_facts(user_id: str, facts: dict[str, str]) -> int:
    """Save facts (keys are already validated). Returns how many were saved."""
    if not facts:
        return 0
    saved = 0
    with get_pool().connection() as conn:
        known = {r["key"]: r["value"] for r in conn.execute(
            "SELECT key,value FROM user_memories WHERE user_id=%s", (user_id,)
        ).fetchall()}
        for key, value in parse_facts(json.dumps(facts)).items():
            if known.get(key) == value or (key not in known and len(known) >= MAX_KEYS_PER_USER):
                continue
            conn.execute("""INSERT INTO user_memories (user_id,key,value) VALUES (%s,%s,%s)
                ON CONFLICT (user_id,key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()
                WHERE user_memories.value IS DISTINCT FROM EXCLUDED.value""", (user_id,key,value))
            known[key] = value
            saved += 1
    return saved


def clean_excerpt(text):
    return _EMAIL_OR_PHONE.sub("[contact]", SECRET_IN_TEXT.sub("[redacted]", text))


def grounded_facts(source, raw):
    """Require some evidence from the current user message, never a previous turn."""
    def words(text):
        return set(re.findall(r"[^\W_]+", text.casefold())) - {
            "i", "we", "the", "a", "an", "and", "to", "my", "our", "for", "of",
            "business", "company", "in", "is", "are", "run", "offer", "prefer", "target",
            "contact", "redacted",
        }
    evidence = words(source)
    return {k: v for k, v in parse_facts(raw).items()
            if words(v) & evidence and "[contact]" not in v and "[redacted]" not in v}
