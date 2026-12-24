from fastapi.testclient import TestClient
from app import auth, chat_service, discovery
from app.main import app
from tests.test_graph import make_agent
from tests.test_workspace import register
from tests.fakes import call, say


def test_search_is_read_only_until_selection(clean_db, monkeypatch):
    auth.attempts.clear()
    client = TestClient(app)
    uid, headers, _ = register(client)
    agent = make_agent()
    monkeypatch.setattr(chat_service, "_graph", agent.graph)
    rows = [dict(name=f"Company {i}", company=f"Company {i}", industry="IT", city="Islamabad",
                 email=None, phone=None, website=None, notes="", source="openstreetmap",
                 source_ref=f"https://www.openstreetmap.org/node/{i}") for i in range(1,4)]
    monkeypatch.setattr(discovery, "search_public", lambda city, category: rows)
    agent.main.script = [call(("search_leads", {"query": "IT industry in Islamabad"})), say("Use the buttons.")]
    def send(message):
        response = client.post("/chat", headers=headers, json={"user_id":uid,"thread_id":"preview","message":message})
        assert response.status_code == 200, response.text
        return response.json()
    def leads():
        return client.get("/leads", headers=headers).json()["leads"]
    result = send("Find IT leads in Islamabad")
    group = result["lead_previews"][0]
    assert group["category"] == "software" and len(group["leads"]) == 3
    assert not leads()
    assert "lead_previews" not in send("yes")
    assert not leads()
    turns = client.get("/threads/preview", headers=headers).json()["turns"]
    assert turns[0]["lead_previews"] == [group] and turns[0]["reply"] == result["reply"]
    data = {"city": group["city"], "category": group["category"], "source_refs":["bogus"]}
    assert client.post("/discovery/save", headers=headers, json=data).status_code == 422
    assert not leads()
    data["source_refs"] = [rows[1]["source_ref"]]
    for _ in range(2):
        assert client.post("/discovery/save", headers=headers, json=data).status_code == 200
    assert [l["name"] for l in leads()] == ["Company 2"]
