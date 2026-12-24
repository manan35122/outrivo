"""Short-term memory trimming: what part of a long thread is sent to the model.

The full thread stays stored in Postgres (checkpointer). Only the model input is trimmed:
  1. keep the most recent MAX_HISTORY_MESSAGES messages, starting on a user message,
     and always keep the whole current turn;
  2. drop the oldest turns while the estimate is above MAX_HISTORY_TOKENS;
  3. shrink tool results from earlier turns to the useful fields (id, company, name, stage);
  4. describe what was dropped in a one-line digest (built in code, no extra model call).
"""

import json

from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from .memory import clean_excerpt
from .config import MAX_HISTORY_MESSAGES, MAX_HISTORY_TOKENS

OLD_TOOL_RESULT_CHARS = 600
LEAD_FIELDS = ("id", "company", "name", "city", "stage")


def text_of(message) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return "".join(b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text")


def _estimate_tokens(messages) -> int:
    return sum(6 + (len(text_of(m).encode()) + len(str(getattr(m, "tool_calls", ""))) + 2) // 3
               for m in messages)


def _compact_tool_message(message: ToolMessage, limit=OLD_TOOL_RESULT_CHARS) -> ToolMessage:
    raw = text_of(message)
    try:
        data = json.loads(raw)
    except ValueError:
        data = None
    if isinstance(data, dict) and isinstance(data.get("leads"), list):
        data = {
            **{k: v for k, v in data.items() if k != "leads"},
            "leads": [{f: lead[f] for f in (*LEAD_FIELDS, "draft_ids", "sent") if f in lead} for lead in data["leads"] if isinstance(lead, dict)],
        }
        raw = json.dumps(data, ensure_ascii=False)
        while len(raw) > limit and data["leads"]:
            data["leads"].pop()
            data["shortened"] = True
            raw = json.dumps(data, ensure_ascii=False)
    if len(raw) > limit:
        raw = json.dumps({"shortened": True, "excerpt": raw[:max(0, limit - 50)]})
    return ToolMessage(content=raw, tool_call_id=message.tool_call_id, name=message.name)


def _digest(dropped) -> str | None:
    if not dropped:
        return None
    # Keep recent user constraints and tool references, never imply an action succeeded.
    said = [text_of(m) for m in dropped if isinstance(m, HumanMessage)][-5:]
    said = [clean_excerpt(text)[:100] for text in said]
    tools = list(dict.fromkeys(call["name"] for m in dropped if isinstance(m, AIMessage)
                              for call in m.tool_calls))[-5:]
    return ("Older messages in this conversation were dropped. Earlier requests: "
            + " | ".join(said) + ". Tools requested: " + ", ".join(tools)
            + ". Verify saved leads and drafts with get_pipeline.")


def trim_history(
    messages,
    max_messages: int = MAX_HISTORY_MESSAGES,
    max_tokens: int = MAX_HISTORY_TOKENS,
) -> tuple[list, str | None]:
    """Return (messages to send to the model, digest of what was dropped or None)."""
    msgs = list(messages)
    humans = [i for i, m in enumerate(msgs) if isinstance(m, HumanMessage)]
    if not humans:
        return msgs, None
    last_human = humans[-1]

    def next_human(i: int) -> int:
        i = min(i, last_human)  # never start after the user's latest message
        while i < last_human and not isinstance(msgs[i], HumanMessage):
            i += 1
        return i

    start = next_human(max(0, len(msgs) - max_messages))
    # Compact before budgeting. Leave the full checkpoint untouched.
    for i in range(start, last_human):
        if isinstance(msgs[i], ToolMessage):
            msgs[i] = _compact_tool_message(msgs[i])
    current = msgs[last_human:]
    results = [m for m in current if isinstance(m, ToolMessage)]
    if results and _estimate_tokens(current) > max_tokens:
        remaining = max_tokens - _estimate_tokens([m for m in current if not isinstance(m, ToolMessage)])
        limit = max(200, remaining * 2 // len(results))
        for i in range(last_human, len(msgs)):
            if isinstance(msgs[i], ToolMessage) and len(text_of(msgs[i]).encode()) > limit:
                msgs[i] = _compact_tool_message(msgs[i], limit)
    while start < last_human and _estimate_tokens(msgs[start:]) > max_tokens:
        start = next_human(start + 1)
    return msgs[start:], _digest(msgs[:start])
