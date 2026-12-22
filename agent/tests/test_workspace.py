"""API integration tests using disposable PostgreSQL and a stubbed model."""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app import auth, chat_service, discovery


def register(client):
    email=f"{uuid.uuid4().hex}@example.test"
    r=client.post("/auth/signup",json={"email":email,"name":"Test Owner","password":"Strong passphrase 123!"})
    assert r.status_code==201,r.text
    data=r.json()
    return data["user"]["id"],{"Authorization":"Bearer "+data["token"]},email


def test_account_workspace(clean_db, monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    assert client.get("/leads").status_code==401
    uid,h,email=register(client)
    other,h2,_=register(client)
    assert client.get("/auth/me",headers=h).json()["user"]["id"]==uid
    assert client.post("/auth/login",json={"email":email,"password":"wrong"}).status_code==401
    assert client.post("/auth/login",json={"email":email,"password":"Strong passphrase 123!"}).status_code==200
    r=client.post("/leads",headers=h,json={"name":"Business One","city":"Lahore","email":"contact@example.test","website":"https://example.test"})
    assert r.status_code==201,r.text
    lid=r.json()["lead"]["id"]
    assert client.get("/leads",headers=h2).json()["total"]==0
    assert client.patch(f"/leads/{lid}",json={"stage":"won"},headers=h2).status_code==404
    assert client.patch(f"/leads/{lid}",json={"stage":"meeting"},headers=h).status_code==200
    batch=client.post("/leads/import",json={"leads":[{"name":"Second","email":"two@example.test"},{"name":"Duplicate","email":"two@example.test"}]},headers=h)
    assert batch.json()=={"inserted":1,"skipped":1}
    draft=client.post("/outreach",headers=h,json={"lead_id":lid,"channel":"email","subject":"Hello","body":"A draft"})
    assert draft.status_code==201,draft.text
    oid=draft.json()["id"]
    assert client.get("/outreach",headers=h2).json()["outreach"]==[]
    assert client.patch(f"/outreach/{oid}",headers=h2,json={"subject":"x","body":"y"}).status_code==409
    assert client.patch(f"/outreach/{oid}",headers=h,json={"subject":"Hello again","body":"Edited"}).status_code==200
    assert client.post(f"/outreach/{oid}/sent",headers=h,json={"confirmed":False}).status_code==422
    assert client.post(f"/outreach/{oid}/sent",headers=h,json={"confirmed":True}).status_code==200
    dash=client.get("/dashboard",headers=h).json()
    assert dash["total"]==2 and dash["sent"]==1 and dash["drafts"]==0
    assert client.put("/memory/business",headers=h,json={"value":"Digital services"}).status_code==200
    assert client.get("/memory",headers=h).json()["facts"]["business"]=="Digital services"
    assert client.get("/memory",headers=h2).json()["facts"]=={}
    assert client.delete("/memory/business",headers=h).status_code==200
    monkeypatch.setattr(chat_service,"run_chat",lambda *a,**k:{"reply":"Hello from Outrivo","tokens":{"in":1,"out":1},"tool_calls":[]})
    payload={"user_id":uid,"thread_id":"test-thread","message":"Hello Outrivo"}
    assert client.post("/chat",headers=h2,json=payload).status_code==403
    assert client.post("/chat",headers=h,json=payload).status_code==200
    assert client.get("/threads",headers=h).json()["threads"][0]["thread_id"]=="test-thread"
    assert client.get("/threads/test-thread",headers=h).json()["turns"][0]["reply"]=="Hello from Outrivo"
    assert client.get("/threads/test-thread",headers=h2).status_code==404
    assert client.post("/auth/password",headers=h,json={"current_password":"Strong passphrase 123!","new_password":"Another passphrase 123!"}).status_code==200
    assert client.post("/auth/logout",headers=h).status_code==200
    assert client.get("/auth/me",headers=h).status_code==401


def test_discovery_save(clean_db, monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    _,h,_=register(client)
    lead={"name":"Real listing","company":"Real listing","industry":"Dental clinics","city":"Lahore","email":None,"phone":None,"website":None,"source":"openstreetmap","source_ref":"https://www.openstreetmap.org/node/123","notes":"Public map listing"}
    monkeypatch.setattr(discovery,"search_public",lambda city,category:[lead])
    assert client.get("/discovery?city=Lahore&category=dental",headers=h).json()["leads"]==[lead]
    payload={"city":"Lahore","category":"dental","source_refs":[lead["source_ref"]]}
    assert client.post("/discovery/save",headers=h,json=payload).status_code==200
    assert client.post("/discovery/save",headers=h,json=payload).status_code==200
    assert client.get("/leads",headers=h).json()["total"]==1
    assert client.post("/discovery/save",headers=h,json={**payload,"source_refs":["https://fake.example"]}).status_code==422


def test_agent_manual_send(clean_db):
    from app.tools import send_outreach
    result=send_outreach.invoke({"outreach_ids":[1]},config={"configurable":{"user_id":"acct_test","request_id":"test"}})
    assert result["status"]=="manual_required" and result["sent"] is False


def test_usage_chart_and_model_privacy(clean_db, monkeypatch):
    import json
    from datetime import datetime, timedelta, timezone
    from app.db import get_pool

    auth.attempts.clear()
    client = TestClient(app)
    uid, headers, _ = register(client)
    owner, owner_headers, _ = register(client)
    monkeypatch.setenv("ADMIN_USER_ID", owner)
    today = datetime.now(timezone.utc).date()
    breakdown = json.dumps([{"provider":"private-provider","model":"private-model","status":"returned","tokens_in":20,"tokens_out":10}])
    with get_pool().connection() as conn:
        for account, ago, tokens_in, tokens_out in [
            (uid, 0, 20, 10), (uid, 0, 5, 2), (uid, 2, 11, 9),
            (uid, 29, 3, 4), (uid, 30, 50, 60), (owner, 0, 999, 888),
        ]:
            day = today - timedelta(days=ago)
            conn.execute(
                """INSERT INTO usage_log(user_id,tokens_in,tokens_out,model_usage,created_at)
                VALUES (%s,%s,%s,%s::jsonb,%s)""",
                (account,tokens_in,tokens_out,breakdown,datetime.combine(day,datetime.min.time(),tzinfo=timezone.utc)),
            )
    response = client.get("/dashboard", headers=headers)
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["models"] == []
    assert "private-model" not in response.text and "private-provider" not in response.text
    assert payload["usage"]["turns"] == 5
    assert payload["usage"]["tokens_in"] == 89 and payload["usage"]["tokens_out"] == 85
    days = payload["daily_usage"]
    assert len(days) == 30
    assert days[0] == {"date":str(today-timedelta(days=29)), "turns":1, "tokens_in":3, "tokens_out":4}
    assert days[-3] == {"date":str(today-timedelta(days=2)), "turns":1, "tokens_in":11, "tokens_out":9}
    assert days[-2] == {"date":str(today-timedelta(days=1)), "turns":0, "tokens_in":0, "tokens_out":0}
    assert days[-1] == {"date":str(today), "turns":2, "tokens_in":25, "tokens_out":12}
    assert sum(d["tokens_in"] for d in days) == 39
    assert client.get("/admin/overview", headers=headers).status_code == 403
    owner_dashboard = client.get("/dashboard", headers=owner_headers).json()
    assert owner_dashboard["models"][0]["model"] == "private-model"
    assert owner_dashboard["daily_usage"][-1]["tokens_in"] == 999
    overview = client.get("/admin/overview", headers=owner_headers)
    assert overview.status_code == 200
    assert overview.json()["models"][0]["calls"] == 6
