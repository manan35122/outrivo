"""Provider-neutral model routing. A fallback retries only an LLM call, never a graph/tool."""
import json
import logging
import time
import threading
from dataclasses import dataclass, replace

from langchain_core.messages import AIMessage, SystemMessage, HumanMessage, ToolMessage
from langchain_core.runnables.config import merge_configs
from langchain_groq import ChatGroq
from langchain_openrouter import ChatOpenRouter

from . import config as settings
from .history import text_of

log = logging.getLogger("outrivo.llm")


class ModelUnavailable(RuntimeError):
    """None of the configured models produced a usable response."""


class ModelRateLimited(ModelUnavailable):
    pass


@dataclass(frozen=True)
class Candidate:
    provider: str
    model_name: str
    client: object


# Share quota pauses across roles in this worker. Never retain user input.
_pauses = {}
_lock = threading.Lock()


def _pause(key, exc):
    response = getattr(exc, "response", None)
    if response is None:
        response = getattr(exc, "raw_response", None)
    headers = getattr(response, "headers", None) or {}
    try:
        delay = float(headers.get("retry-after", 60))
    except (ValueError, TypeError):
        delay = 60
    with _lock:
        _pauses[key] = max(_pauses.get(key, 0), time.monotonic() + min(86400, max(1, delay)))


def provider_specs(role="main"):
    primary = ((settings.PRIMARY_PROVIDER, settings.PRIMARY_MODEL) if role == "main"
               else ("groq", settings.BACKGROUND_MODEL))
    return tuple(dict.fromkeys((
        primary,
        (settings.FALLBACK_PROVIDER, settings.FALLBACK_MODEL),
        ("groq", settings.BACKUP_MODEL),
    )))


def provider_key(provider: str) -> str:
    keys = {"groq": settings.GROQ_API_KEY, "openrouter": settings.OPENROUTER_API_KEY}
    if provider not in keys:
        raise ValueError(f"Unsupported LLM provider: {provider}")
    return keys[provider]


def _make_candidate(provider, model_name, max_tokens, timeout):
    key = provider_key(provider)
    if not key:
        raise ModelUnavailable(f"Missing API key for {provider}")
    if not model_name:
        raise ValueError(f"Missing model name for {provider}")

    if provider == "groq":
        kwargs = {}
        if model_name.startswith("qwen/"):
            kwargs["reasoning_effort"] = "none"
        elif "gpt-oss" in model_name:
            kwargs["reasoning_effort"] = "low"
        client = ChatGroq(
            model=model_name, api_key=key, max_tokens=max_tokens,
            timeout=timeout, max_retries=0, temperature=settings.TEMPERATURE, **kwargs,
        )
    else:
        # Fail closed: do not route to a paid variant accidentally.
        if not model_name.endswith(":free"):
            raise ValueError("OpenRouter model must end in :free (free-only configuration)")
        client = ChatOpenRouter(
            model=model_name, api_key=key, max_tokens=max_tokens,
            timeout=int(timeout * 1000), max_retries=0,
            reasoning={"effort": "low"} if "gpt-oss" in model_name else None,
            openrouter_provider={"require_parameters": True},
            app_title="Outrivo",
        )
    return Candidate(provider, model_name, client)


def _messages_for_provider(messages, candidate):
    """Translate saved tool turns to portable LangChain messages.

    The old checkpoints may contain Anthropic content blocks. Do not pass
    another vendor's blocks or reasoning details to an OpenAI-compatible API.
    Preserve the exact tool IDs, arguments and results across provider switches.
    """
    if not isinstance(messages, (list, tuple)):
        return messages
    portable = []
    for m in messages:
        if isinstance(m, AIMessage):
            metadata = m.response_metadata or {}
            if (
                metadata.get("outrivo_provider") == candidate.provider
                and metadata.get("outrivo_model") == candidate.model_name
            ):
                # Same model: keep its native continuation metadata.
                portable.append(m)
            else:
                portable.append(AIMessage(
                    content=text_of(m), tool_calls=m.tool_calls, id=m.id,
                ))
        elif isinstance(m, ToolMessage):
            portable.append(ToolMessage(
                content=text_of(m), tool_call_id=m.tool_call_id, name=m.name, id=m.id,
            ))
        elif isinstance(m, HumanMessage):
            portable.append(HumanMessage(content=text_of(m), id=m.id))
        elif isinstance(m, SystemMessage):
            portable.append(SystemMessage(content=text_of(m), id=m.id))
        else:
            portable.append(m)
    return portable


def _validate_reply(reply, role):
    if not isinstance(reply, AIMessage):
        raise ValueError("Expected a chat message")
    if reply.invalid_tool_calls:
        raise ValueError("Provider returned malformed tool calls")
    if (reply.response_metadata or {}).get("finish_reason") in {"length", "content_filter", "error"}:
        raise ValueError("Provider did not finish its response")
    text = text_of(reply).strip()
    if role == "classifier":
        verdict = text.upper()
        if verdict not in {"ON", "OFF"} or reply.tool_calls:
            raise ValueError("Invalid topic verdict")
    elif role == "revision":
        from .draft_context import parse_revision
        if reply.tool_calls:
            raise ValueError("Unexpected action during a draft review")
        parse_revision(text)
    elif role == "extractor":
        if reply.tool_calls:
            raise ValueError("Unexpected tool call from memory extractor")
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start or not isinstance(json.loads(text[start:end+1]), dict):
            raise ValueError("Invalid memory JSON")
    elif not (text or reply.tool_calls):
        raise ValueError("Empty model response")
    return reply


class ProviderRouter:
    """Small chat-model adapter that binds the same tools independently to each client."""

    def __init__(self, candidates, role="main"):
        self.candidates = tuple(candidates)
        self.role = role
        if not self.candidates:
            raise ModelUnavailable("Configure GROQ_API_KEY and/or OPENROUTER_API_KEY")

    def bind_tools(self, tools, **kwargs):
        # Binding after creating a generic fallback Runnable is not supported;
        # bind each real chat model before wrapping it instead.
        candidates = []
        for c in self.candidates:
            options = dict(kwargs)
            # GPT-OSS performs the tools sequentially; the Qwen primary may batch.
            if "gpt-oss" in c.model_name:
                options["parallel_tool_calls"] = False
            candidates.append(replace(c, client=c.client.bind_tools(tools, **options)))
        return ProviderRouter(candidates, self.role)

    def invoke(self, messages, config=None):
        limited = False
        for c in self.candidates:
            key = (c.provider, c.model_name)
            with _lock:
                paused = _pauses.get(key, 0) > time.monotonic()
            if paused:
                limited = True
                continue
            # Preserve LangGraph's callbacks, request context, and user isolation.
            invocation_config = merge_configs(config or {}, {"metadata": {
                "outrivo_provider": c.provider, "outrivo_model": c.model_name,
                "outrivo_role": self.role,
            }})
            try:
                response = c.client.invoke(_messages_for_provider(messages, c), invocation_config)
                response = _validate_reply(response, self.role)
                response.response_metadata.update(
                    outrivo_provider=c.provider, outrivo_model=c.model_name,
                )
                log.info("model=%s provider=%s role=%s status=ok", c.model_name, c.provider, self.role)
                return response
            except Exception as exc:
                if getattr(exc, "status_code", None) == 429 or type(exc).__name__ in {
                    "RateLimitError", "TooManyRequestsResponseError"
                }:
                    limited = True
                    _pause(key, exc)
                # Never log provider exception bodies; they might contain secrets.
                log.warning("model=%s provider=%s role=%s status=failed error_type=%s",
                            c.model_name, c.provider, self.role, type(exc).__name__)
        if limited:
            raise ModelRateLimited("Rate limited and no alternate model available")
        raise ModelUnavailable("All configured language models are unavailable")


def build_model(role="main"):
    caps = {
        "main": (settings.MAX_OUTPUT_TOKENS, settings.FALLBACK_MAX_OUTPUT_TOKENS),
        "classifier": (settings.CLASSIFIER_OUTPUT_TOKENS, settings.FALLBACK_CLASSIFIER_OUTPUT_TOKENS),
        "extractor": (settings.EXTRACTOR_OUTPUT_TOKENS, settings.FALLBACK_EXTRACTOR_OUTPUT_TOKENS),
    }
    candidates = []
    for index, (provider, model_name) in enumerate(provider_specs(role)):
        if not provider_key(provider):
            log.warning("Skipping unconfigured LLM provider: %s", provider)
            continue
        timeout = settings.LLM_TIMEOUT_SECONDS if provider == "groq" else settings.FALLBACK_LLM_TIMEOUT_SECONDS
        candidates.append(_make_candidate(provider, model_name, caps[role][int(provider == "openrouter")], timeout))
    return ProviderRouter(candidates, role)


def probe_provider(provider, model_name, fallback=False):
    """Test one configured provider directly, without silently falling back."""
    timeout = settings.FALLBACK_LLM_TIMEOUT_SECONDS if fallback else settings.LLM_TIMEOUT_SECONDS
    from .tools import ALL_TOOLS
    candidate = _make_candidate(provider, model_name, 1200 if fallback else 768, timeout)
    if model_name == settings.BACKGROUND_MODEL:
        return ProviderRouter([candidate], "classifier").invoke(
            [SystemMessage("Reply with exactly ON."), HumanMessage("Confirm connectivity.")]
        )
    # Request the real tool schema but never execute a probe against customer data.
    reply = ProviderRouter([candidate]).bind_tools(ALL_TOOLS).invoke([
        SystemMessage("Use get_pipeline to answer pipeline questions. Call it once without a filter."),
        HumanMessage("Show my pipeline."),
    ])
    if len(reply.tool_calls) != 1 or reply.tool_calls[0]["name"] != "get_pipeline":
        raise ValueError("Expected a pipeline tool call")
    return reply
