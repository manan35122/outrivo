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
