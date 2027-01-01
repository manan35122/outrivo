"""Runs one chat turn: builds the graph once, calls it, and shapes the API response."""

import logging
import threading

from langchain_core.messages import AIMessage, HumanMessage
from langgraph.checkpoint.postgres import PostgresSaver

from . import usage
from .callbacks import RunCollector
from .llm_provider import ModelRateLimited, ModelUnavailable, build_model, probe_provider, provider_specs, provider_key
from .db import get_pool
from .graph import EMPTY_REPLY, build_graph
from .history import text_of
from .safety import redact

log = logging.getLogger("outrivo.chat")

RECURSION_LIMIT = 30  # last-resort backstop; the per-turn tool cap normally stops far earlier
FRIENDLY_ERROR = "Sorry, something went wrong on my side. Please try again in a moment."

_graph = None
_graph_lock = threading.Lock()


def thread_key(user_id: str, thread_id: str) -> str:
    """The id the checkpointer stores a conversation under.

    It includes the user_id (length-prefixed, so no two pairs can collide), so two users can
    never share or read a thread, even if they send the identical thread_id string.
    """
    return f"{len(user_id)}:{user_id}:{thread_id}"


def get_graph():
    """Build the graph on first use. A failed build is retried on the next request."""
    global _graph
    if _graph is None:
        with _graph_lock:
            if _graph is None:
                checkpointer = PostgresSaver(get_pool())
                checkpointer.setup()  # creates the checkpoint tables if they do not exist yet
                _graph = build_graph(
                    main_llm=build_model("main"),
                    classifier_llm=build_model("classifier"),
                    extractor_llm=build_model("extractor"),
                    checkpointer=checkpointer,
                )
    return _graph


def warm_up() -> None:
    """Called in the background at startup so the first real request is not slow."""
    try:
        get_graph()
        log.info("graph ready")
        # Temporary release check. One transactionally reserved attempt per synthetic case.
        import json
        import time
        from evaluation.live import CASES, measure
        from psycopg.types.json import Jsonb
        for case in CASES:
            tag = "launch-20270101-" + case.id
            with get_pool().connection() as conn, conn.transaction():
                conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (tag,))
                claim = conn.execute("""INSERT INTO usage_log(user_id,thread_id,tokens_in,tokens_out,cost_usd,model_usage)
                    SELECT 'system_model_probe',%s,0,0,0,%s WHERE now() < '2027-01-01 10:00:00+00'
                    AND NOT EXISTS (SELECT 1 FROM usage_log WHERE user_id='system_model_probe'
                        AND model_usage @> %s) RETURNING id""",
                    (f"tools-v2:{case.provider}:{case.model}",Jsonb([{"evaluation":tag}]),
                     Jsonb([{"evaluation":tag}]))).fetchone()
            if not claim:
                continue
            row = measure(case)
            log.info("release_eval_v1 %s",json.dumps(row,separators=(",",":")))
            ti,to = row.get("tokens_in") or 0,row.get("tokens_out") or 0
            entry = {**row,"evaluation":tag,"role":"release_eval","tokens_in":ti,"tokens_out":to,
                     "status":"returned" if "error" not in row else "failed"}
            with get_pool().connection() as conn:
                conn.execute("UPDATE usage_log SET model_usage=%s,tokens_in=%s,tokens_out=%s WHERE id=%s AND user_id='system_model_probe'",
                             (Jsonb([entry]),ti,to,claim["id"]))
            time.sleep(8)

    except Exception:
        log.exception("warm-up failed (will retry on the first request)")


def _probe_fallback_once() -> None:
    """Non-blocking startup check, at most once per UTC day per model."""
    import os
    if os.getenv("PROBE_FALLBACK_ON_STARTUP", "1") != "1":
        return
    for provider, model in dict.fromkeys((*provider_specs(), *provider_specs("classifier"))):
        if provider_key(provider):
            _check_model(provider, model)


def _check_model(provider, model):
    probe_user = "system_model_probe"
    probe_thread = f"tools-v2:{provider}:{model}"
    try:
        with get_pool().connection() as conn:
            prior = conn.execute("""SELECT 1 FROM usage_log WHERE user_id=%s AND thread_id=%s
                AND created_at>=now()-interval '24 hours' LIMIT 1""", (probe_user, probe_thread)).fetchone()
            if prior:
                return
        try:
            res = probe_provider(provider, model, fallback=provider == "openrouter")
            tokens = res.usage_metadata or {}
            count_in, count_out = int(tokens.get("input_tokens", 0)), int(tokens.get("output_tokens", 0))
            status = "returned"
            log.info("model startup probe passed provider=%s model=%s", provider, model)
        except Exception as exc:
            count_in, count_out, status = 0, 0, "failed"
            log.warning("model startup probe failed provider=%s model=%s error_type=%s", provider, model, type(exc).__name__)
        usage.record_usage(probe_user, probe_thread, count_in, count_out, [
            {"provider":provider,"model":model,"role":"startup_probe","status":status,"tokens_in":count_in,"tokens_out":count_out}
        ])
    except Exception:
        log.exception("model startup probe could not be recorded")



def _final_reply(result: dict) -> str:
    for message in reversed(result.get("messages", [])):
        if isinstance(message, AIMessage):
            text = text_of(message).strip()
            if text:
                return text
    return EMPTY_REPLY


def run_chat(user_id: str, thread_id: str, message: str, request_id: str | None = None, *, scope=None) -> dict:
    collector = RunCollector()
    config = {
        "configurable": {
            "thread_id": thread_key(user_id, thread_id),
            "user_id": scope or user_id,
            "request_id": request_id,
        },
        "callbacks": [collector],
        "recursion_limit": RECURSION_LIMIT,
    }
    error = None
    try:
        result = get_graph().invoke({"messages": [HumanMessage(content=message)]}, config)
        reply = _final_reply(result)
    except ModelRateLimited:
        reply = "The AI service has reached a usage limit. Please try again later."
        error = "model_rate_limited"
    except ModelUnavailable:
        reply = "The AI service is temporarily unavailable. Please try again shortly."
        error = "model_unavailable"
    except Exception:
        log.exception("chat failed user=%s", user_id)
        reply, error = FRIENDLY_ERROR, "agent_error"

    reply, _ = redact(reply)
    try:
        if collector.tokens_in or collector.tokens_out or collector.model_usage:
            usage.record_usage(user_id, thread_id, collector.tokens_in, collector.tokens_out, collector.model_usage)
    except Exception:
        log.exception("could not record usage")

    response = {
        "reply": reply,
        "tool_calls": collector.tool_calls,
        "tokens": {"in": collector.tokens_in, "out": collector.tokens_out},
    }
    if not error and result.get("messages"):
        last = result["messages"][-1]
        if isinstance(last, AIMessage):
            for key in ("lead_previews","revision","draft_ref"):
                if last.response_metadata.get(key):
                    response[key] = last.response_metadata[key]
    if error:
        response["error"] = error
    return response
