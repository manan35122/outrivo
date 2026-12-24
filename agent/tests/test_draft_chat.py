import json
import pytest
from fastapi.testclient import TestClient
from app import auth, chat_service, memory, tools, workspace
from app.db import get_pool
from app.main import app
from .test_graph import make_agent
from .test_workspace import register
from .fakes import say


@pytest.fixture
def setup(clean_db,monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    uid,h,_=register(client)
    agent=make_agent()
    monkeypatch.setattr(chat_service,"_graph",agent.graph)
    return client,uid,h,agent


def seed(client,h,body="Let's talk soon."):
    lead=client.post("/leads",headers=h,json={"name":"Sam","company":"NETSOL Technologies","industry":"IT","city":"Islamabad","notes":"Fleet software"}).json()["lead"]
    return client.post("/outreach",headers=h,json={"lead_id":lead["id"],"subject":"Hello","body":body}).json()["id"]


def chat(client,h,uid,msg):
    r=client.post("/chat",headers=h,json={"user_id":uid,"thread_id":"example","message":msg})
    assert r.status_code==200,r.text
    assert "error" not in r.json(),r.text
    return r.json()


def test_revision_is_scoped_and_explicit(setup):
    c,uid,h,a=setup
    oid=seed(c,h)
    _,other,_=register(c)
    seed(c,other,"Other user confidential")
    memory.save_memory(uid,"offer","UX audits")
    a.main.script=[say(json.dumps({"subject":"Fleet UI","body":"Can we review your fleet workflow?","reason":"Specific next step."}))]
    result=chat(c,h,uid,"netsol draft is too vague")
    prompt=a.main.seen[-1][1].content
    assert "UX audits" in prompt and "Let's talk soon." in prompt and "Fleet software" in prompt
    assert "Other user confidential" not in prompt
    rev=result["revision"]
    assert rev["id"]==oid
    assert c.get("/threads/example",headers=h).json()["turns"][0]["revision"]==rev
    assert c.get("/outreach",headers=h).json()["outreach"][0]["subject"]=="Hello"
    assert c.patch(f"/outreach/{oid}",headers=other,json=rev).status_code==409
    assert c.patch(f"/outreach/{oid}",headers=h,json=rev).status_code==200
    assert c.patch(f"/outreach/{oid}",headers=h,json=rev).status_code==409
    assert "fleet workflow" in chat(c,h,uid,"netsol email draft")["reply"]
    assert len(a.main.seen)==1
    assert c.get("/outreach",headers=h).json()["outreach"][0]["status"]=="draft"


def test_delete_is_atomic_and_scoped(setup):
    c,uid,h,a=setup
    oid=seed(c,h)
    memory.save_memory(uid,"location","Lahore")
    other,oh,_=register(c)
    chat(c,h,uid,"netsol email draft")
    assert c.delete("/threads/example",headers=oh).status_code==404
    chat(c,oh,other,"hello")
    with workspace.thread_lock(uid,"example"):
        assert c.delete("/threads/example",headers=h).status_code==409
    assert c.delete("/threads/example",headers=h).status_code==200
    assert c.get("/threads/example",headers=h).status_code==404
    assert c.get("/threads/example",headers=oh).status_code==200
    assert memory.load_memories(uid)=={"location":"Lahore"}
    assert c.get("/outreach",headers=h).json()["outreach"][0]["id"]==oid
    with get_pool().connection() as conn:
        for table in ("checkpoints","checkpoint_writes","checkpoint_blobs"):
            assert not conn.execute(f"SELECT 1 FROM {table} WHERE thread_id=%s",(chat_service.thread_key(uid,"example"),)).fetchone()
        assert not conn.execute("SELECT 1 FROM workspace_turns WHERE user_id=%s",(uid,)).fetchone()


def test_ambiguous_and_sent(setup):
    c,uid,h,a=setup
    oid=seed(c,h)
    cfg={"configurable":{"user_id":uid}}
    other=tools.draft_outreach.invoke({"lead_id":c.get("/leads",headers=h).json()["leads"][0]["id"],
                                      "subject":"Follow-up","body":"Other draft"},cfg)["outreach_id"]
    assert "Which draft" in chat(c,h,uid,"netsol draft is too vague")["reply"]
    assert "Other draft" in chat(c,h,uid,f"read draft #{other}")["reply"]
    assert c.post(f"/outreach/{oid}/sent",headers=h,json={"confirmed":True}).status_code==200
    assert "couldn't find" in chat(c,h,uid,f"improve draft #{oid}")["reply"]
    assert len(a.main.seen)==0
    assert tools.get_pipeline.invoke({"section":"drafts","query":"netSOL"},cfg)["drafts"][0]["body"]=="Other draft"
    for section in ("campaigns","tasks"):
        assert tools.get_pipeline.invoke({"section":section},cfg)=={section:[]}


def test_scoped_team_conversation(setup):
    c,uid,h,a=setup
    seed(c,h,"Personal draft")
    with get_pool().connection() as conn:
        conn.execute("UPDATE app_users SET email_verified_at=now() WHERE id=%s",(uid,))
    tid=c.post("/teams",headers=h,json={"name":"Studio","offer":"Design","target_market":"IT","location":"Karachi"}).json()["id"]
    th={**h,"X-Outrivo-Workspace":tid}
    seed(c,th,"Team draft")
    assert "Team draft" in chat(c,th,uid,"netsol email draft")["reply"]
    assert not c.get("/threads",headers=h).json()["threads"]
    assert c.get("/threads",headers=th).json()["threads"][0]["thread_id"]=="example"
    assert c.get(f"/threads/{tid}:example",headers=h).status_code==422
    assert "Personal draft" in chat(c,h,uid,"netsol email draft")["reply"]
    assert c.delete("/threads/example",headers=h).status_code==200
    assert c.get("/threads/example",headers=th).status_code==200
    with get_pool().connection() as conn:
        conn.execute("DELETE FROM team_members WHERE team_id=%s",(tid,))
    assert c.get("/threads/example",headers=th).status_code==403


def test_revision_followup_and_numbered_choice(setup):
    c,uid,h,a=setup
    oid=seed(c,h)
    cfg={"configurable":{"user_id":uid}}
    tools.draft_outreach.invoke({"lead_id":c.get("/leads",headers=h).json()["leads"][0]["id"],
                                  "subject":"Other","body":"Second message"},cfg)
    assert "Which draft" in chat(c,h,uid,"Netsol draft is too vague")["reply"]
    a.main.script=[say(json.dumps({"subject":"Specific","reason":"Focus","body":"Tuesday?"})),
                   say(json.dumps({"subject":"Specific","reason":"Tone","body":"How about Tuesday?"}))]
    assert chat(c,h,uid,str(oid))["revision"]["id"]==oid
    assert chat(c,h,uid,"Make it friendlier")["revision"]["body"]=="How about Tuesday?"
    assert "Tuesday?" in a.main.seen[-1][1].content


def test_malformed_editor_response_uses_next_model():
    from app.llm_provider import ProviderRouter, Candidate
    from .test_llm_provider import Stub
    fallback=say('{"subject":"Hello","reason":"Specific","body":"Tuesday?"}')
    router=ProviderRouter([Candidate("groq","a",Stub(say("unstructured"))),
                           Candidate("groq","b",Stub(fallback))],"revision")
    assert router.invoke([]).content==fallback.content
