"""Fallback and cross-provider tool history tests, with real SDKs against a local stub."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from langchain_core.messages import AIMessage, HumanMessage, SystemMessage, ToolMessage
from langchain_groq import ChatGroq
from langchain_openrouter import ChatOpenRouter

from app import config, llm_provider
from app.callbacks import RunCollector
from app.llm_provider import Candidate, ModelUnavailable, ProviderRouter
from app.tools import ALL_TOOLS


class Stub:
    def __init__(self, *responses):
        self.responses = list(responses)
        self.seen = []
        self.bound = None

    def bind_tools(self, tools, **kwargs):
        self.bound = (tools, kwargs)
        return self

    def invoke(self, messages, config=None):
        self.seen.append((messages, config))
        result = self.responses.pop(0)
        if isinstance(result, Exception):
            raise result
        return result


def router(primary, fallback, role="main"):
    return ProviderRouter([
        Candidate("groq", "openai/gpt-oss-120b", primary),
        Candidate("openrouter", "z-ai/glm-5.3:free", fallback),
    ], role)


def test_primary_success_never_invokes_fallback():
    p, f = Stub(AIMessage(content="Primary")), Stub()
    result = router(p, f).invoke([HumanMessage(content="Hi")])
    assert result.content == "Primary"
    assert result.response_metadata["outrivo_provider"] == "groq"
    assert not f.seen


def test_fallback_binds_tools_and_keeps_context():
    p, f = Stub(TimeoutError()), Stub(AIMessage(content="Fallback"))
    r = router(p, f).bind_tools(ALL_TOOLS)
    result = r.invoke([HumanMessage(content="Hi")], {"configurable": {"user_id": "alice"}})
    assert p.bound[0] == f.bound[0] == ALL_TOOLS
    assert "parallel_tool_calls" not in f.bound[1]
    assert f.seen[0][1]["configurable"]["user_id"] == "alice"
    assert result.response_metadata["outrivo_provider"] == "openrouter"


def test_both_providers_unavailable():
    with pytest.raises(ModelUnavailable, match="unavailable"):
        router(Stub(TimeoutError()), Stub(RuntimeError("API failed"))).invoke([HumanMessage(content="Hi")])


@pytest.mark.parametrize(("role", "bad", "good"), [
    ("main", "", "Hi"),
    ("classifier", "No idea", "OFF"),
    ("extractor", "not JSON", '{"business":"agency"}'),
])
def test_invalid_response_triggers_fallback(role, bad, good):
    p, f = Stub(AIMessage(content=bad)), Stub(AIMessage(content=good))
    assert router(p, f, role).invoke([HumanMessage(content="Hi")]).content == good


def test_previous_anthropic_tool_turn_is_portable():
    message = AIMessage(
        content=[{"type": "text", "text": "Searching."},
                 {"type": "tool_use", "id": "toolu_1", "name": "get_pipeline", "input": {}}],
        tool_calls=[{"name": "get_pipeline", "args": {}, "id": "toolu_1", "type": "tool_call"}],
        additional_kwargs={"reasoning_content": "old hidden reasoning"},
    )
    p, f = Stub(TimeoutError()), Stub(AIMessage(content="Pipeline found."))
    router(p, f).invoke([SystemMessage(content="Outrivo"), HumanMessage(content="Show leads"),
                         message, ToolMessage(content='{"total":1}', tool_call_id="toolu_1")])
    for client in (p, f):
        actual = client.seen[0][0]
        assert actual[2].content == "Searching."
        assert actual[2].tool_calls[0]["id"] == actual[3].tool_call_id
        assert not actual[2].additional_kwargs


def test_missing_primary_key_allows_configured_fallback(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "")
    monkeypatch.setattr(config, "OPENROUTER_API_KEY", "mock")
    monkeypatch.setattr(llm_provider, "_make_candidate",
                        lambda provider, name, *args: Candidate(provider, name, Stub(AIMessage(content="Hi"))))
    r = llm_provider.build_model()
    assert len(r.candidates) == 1 and r.candidates[0].provider == "openrouter"


def test_no_keys_fails_clearly(monkeypatch):
    monkeypatch.setattr(config, "GROQ_API_KEY", "")
    monkeypatch.setattr(config, "OPENROUTER_API_KEY", "")
    with pytest.raises(ModelUnavailable):
        llm_provider.build_model()


def test_paid_openrouter_model_rejected(monkeypatch):
    monkeypatch.setattr(config, "OPENROUTER_API_KEY", "mock")
    with pytest.raises(ValueError, match="free"):
        llm_provider._make_candidate("openrouter", "openai/gpt-oss-120b", 900, 5)


@pytest.fixture
def fake_api(monkeypatch):
    # Local SDK calls must not go through the execution environment's proxy.
    for name in ("HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("NO_PROXY", "127.0.0.1,localhost")
    servers = []

    def make():
        requests, replies = [], []

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append(body)
                status, response = replies.pop(0)
                payload = json.dumps(response).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *args):
                pass

        server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return f"http://127.0.0.1:{server.server_port}/v1", requests, replies
    yield make
    for server in servers:
        server.shutdown()
        server.server_close()


def response(model, message, finish_reason="stop"):
    return {
        "id": "chatcmpl_test", "object": "chat.completion", "created": 1, "model": model, "system_fingerprint": "fp_test",
        "choices": [{"index": 0, "message": {"role": "assistant", **message}, "finish_reason": finish_reason}],
        "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
    }


def test_real_sdk_fallback_tool_round_trip(fake_api, monkeypatch):
    clock = [100.]
    from types import SimpleNamespace
    monkeypatch.setattr(llm_provider, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    monkeypatch.setattr(llm_provider, "_pauses", {})
    groq_url, groq_requests, groq_replies = fake_api()
    router_url, router_requests, router_replies = fake_api()
    p_model = "openai/gpt-oss-120b"
    f_model = "z-ai/glm-5.3:free"
    primary = ChatGroq(model=p_model, api_key="test-key", base_url=groq_url,
                       reasoning_effort="low", max_retries=0, timeout=2)
    fallback = ChatOpenRouter(model=f_model, api_key="test-key", base_url=router_url,
                              max_retries=0, timeout=2000)
    r = router(primary, fallback).bind_tools(ALL_TOOLS)
    groq_replies.extend([
        (429, {"error": {"message": "quota", "type": "rate_limit_error"}}),
        (200, response(p_model, {"content": "You have one lead."})),
    ])
    router_replies.append((200, response(f_model, {"content": None, "tool_calls": [{
        "id": "call_1", "type": "function",
        "function": {"name": "get_pipeline", "arguments": "{}"},
    }]}, "tool_calls")))

    messages = [SystemMessage(content="Outrivo"), HumanMessage(content="My pipeline")]
    collector = RunCollector()
    cfg = {"callbacks": [collector], "configurable": {"user_id": "alice"}}
    tool_call = r.invoke(messages, cfg)
    assert tool_call.tool_calls[0]["name"] == "get_pipeline"
    assert tool_call.response_metadata["outrivo_provider"] == "openrouter"

    clock[0] += 61
    reply = r.invoke([*messages, tool_call, ToolMessage(content='{"total":1}', tool_call_id="call_1")], cfg)
    assert reply.content == "You have one lead."
    assert reply.response_metadata["outrivo_provider"] == "groq"
    for request in [groq_requests[0], router_requests[0]]:
        for spec in request["tools"]:
            assert not {"user_id", "config", "request_id"} & set(spec["function"]["parameters"]["properties"])
    assert groq_requests[1]["messages"][-1]["tool_call_id"] == "call_1"
    assert collector.tokens_in == 200 and collector.tokens_out == 40
    assert [entry["provider"] for entry in collector.model_usage] == ["groq", "openrouter", "groq"]
    assert collector.model_usage[0]["status"] == "error"


@pytest.mark.usefixtures("clean_db")
def test_graph_failover_after_completed_tool_does_not_replay_it(monkeypatch):
    from langgraph.checkpoint.postgres import PostgresSaver
    from app import chat_service
    from app.db import get_pool
    from app.graph import build_graph
    from .fakes import ScriptedModel, call

    p = Stub(call(("search_leads", {"query": "dental clinic Lahore", "limit": 1})),
             TimeoutError("primary unavailable after tool"))
    f = Stub(AIMessage(content="Found one dental clinic."))
    graph = build_graph(router(p, f), ScriptedModel(), ScriptedModel(), PostgresSaver(get_pool()))
    monkeypatch.setattr(chat_service, "_graph", graph)
    result = chat_service.run_chat("alice", "t1", "Find one dental clinic in Lahore", "r1")
    assert result["reply"] == "Found one dental clinic."
    assert [c["name"] for c in result["tool_calls"]] == ["search_leads"]
    assert f.seen[0][0][-1].type == "tool"
    with get_pool().connection() as conn:
        count = conn.execute("SELECT count(*) AS n FROM leads WHERE user_id=%s", ("alice",)).fetchone()["n"]
    assert count == 1
