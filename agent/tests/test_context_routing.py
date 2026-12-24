import json
from types import SimpleNamespace

import pytest
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from app import chat_service, config, history, llm_provider as llm, memory
from .test_llm_provider import Stub
from .test_graph import make_agent
from .fakes import say, facts


def test_roles_and_binding(monkeypatch):
    for var in ("ALL_PROXY", "all_proxy", "HTTP_PROXY", "HTTPS_PROXY", "http_proxy", "https_proxy"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(config, "GROQ_API_KEY", "test")
    monkeypatch.setattr(config, "OPENROUTER_API_KEY", "test")
    from app.tools import ALL_TOOLS
    models = llm.build_model().bind_tools(ALL_TOOLS).candidates
    assert [c.model_name for c in models] == [config.PRIMARY_MODEL, config.FALLBACK_MODEL, config.BACKUP_MODEL]
    for role in ("classifier", "extractor"):
        assert llm.build_model(role).candidates[0].model_name == config.BACKGROUND_MODEL


def test_rate_limit_skip_recovery_and_third_route(monkeypatch):
    monkeypatch.setattr(llm, "_pauses", {})
    clock = [0.]
    monkeypatch.setattr(llm, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    error = RuntimeError()
    error.status_code = 429
    error.response = SimpleNamespace(headers={"retry-after":"10"})
    p, f, b = Stub(error, say("back")), Stub(TimeoutError(), TimeoutError()), Stub(say("backup"), say("again"))
    router = llm.ProviderRouter([llm.Candidate("groq","p",p), llm.Candidate("openrouter","f",f),
                                 llm.Candidate("groq","b",b)])
    assert router.invoke([]).content == "backup"
    clock[0] += 9
    assert router.invoke([]).content == "again"
    assert len(p.seen) == 1
    clock[0] += 2
    assert router.invoke([]).content == "back"


def test_context_compacts_before_dropping_and_preserves_ids():
    raw = json.dumps({"leads":[{"id":12,"draft_ids":[4],"notes":"x"*9000}]})
    turn = [HumanMessage("My pipeline"), AIMessage("",tool_calls=[{"name":"get_pipeline","args":{},"id":"x"}]),
            ToolMessage(raw,tool_call_id="x")]
    for extra in ([], [AIMessage("one"),HumanMessage("draft?")]):
        kept, digest = history.trim_history(turn + extra, max_tokens=300)
        assert digest is None and json.loads(kept[2].content)["leads"] == [{"id":12,"draft_ids":[4]}]
        assert kept[2].tool_call_id == "x" and turn[2].content == raw


def test_private_digest():
    _, digest = history.trim_history([HumanMessage("My email is foo@example.org password: private"),
                                      AIMessage("ok"), HumanMessage("Hi")], max_messages=1)
    assert "foo@" not in digest and "private" not in digest


@pytest.mark.usefixtures("clean_db")
def test_durable_corrections_and_temporary_preferences(monkeypatch):
    agent = make_agent()
    monkeypatch.setattr(chat_service, "_graph", agent.graph)
    agent.ext.script = [facts(location="Lahore",business="Imaginary"), facts(location="Karachi")]
    agent.main.script = [say("ok") for _ in range(5)]
    for i, msg in enumerate(["My location is Lahore", "My location is now Karachi",
                             "I prefer formal emails for this campaign", "What is my location?",
                             "I need leads in Islamabad"]):
        chat_service.run_chat("alice", str(i), msg)
    assert len(agent.ext.seen) == 2
    assert memory.load_memories("alice") == {"location":"Karachi"}
    assert "Karachi" in agent.main.seen[-1][0].content
    assert memory.save_facts("alice",{"location":"Karachi"}) == 0


@pytest.mark.parametrize("exc,code", [(llm.ModelRateLimited,"model_rate_limited"),
                                     (llm.ModelUnavailable,"model_unavailable")])
def test_clear_failure_messages(monkeypatch, exc, code):
    monkeypatch.setattr(chat_service, "_graph", Stub(exc("private upstream response")))
    result = chat_service.run_chat("alice","t1","Hello")
    assert result["error"] == code
    assert "private" not in result["reply"]


def test_probes_require_real_tool_and_never_execute(monkeypatch):
    from .fakes import call
    from app.tools import ALL_TOOLS
    client = Stub(say("ON"), call(("get_pipeline", {})))
    monkeypatch.setattr(llm, "_make_candidate",lambda *args: llm.Candidate("groq","test",client))
    with pytest.raises(ValueError):
        llm.probe_provider("groq","test")
    assert llm.probe_provider("groq","test").tool_calls[0]["name"] == "get_pipeline"
    assert client.bound[0] == ALL_TOOLS
