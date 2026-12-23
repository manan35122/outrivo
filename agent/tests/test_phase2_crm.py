"""Phase 2 CRM integration: owner isolation, duplicates, scoring, bulk and timeline."""
from fastapi.testclient import TestClient
from app.main import app
from app import auth, crm, discovery
from tests.test_workspace import register


def test_phase2_crm(clean_db, monkeypatch):
    auth.attempts.clear()
    client = TestClient(app)
    uid,h,_ = register(client)
    _,other,_ = register(client)
    def call(method,path,headers=h,**kw):
        return client.request(method,path,headers=headers,**kw)
    assert call("PUT","/memory/target_market",json={"value":"Dental clinics"}).status_code==200
    assert call("PUT","/memory/location",json={"value":"Lahore"}).status_code==200
    assert call("PUT","/memory/offer",json={"value":"Web design"}).status_code==200
    one=call("POST","/leads",json={"name":"Sample Clinic","company":"Sample Clinic","city":"Lahore","industry":"Dental clinics","email":"Sales@example.test","follow_up_on":"2027-01-05"})
    assert one.status_code==201,one.text
    lid=one.json()["lead"]["id"]
    assert call("POST","/leads",json={"name":"Other","email":" sales@EXAMPLE.test "}).status_code==409
    assert call("POST","/leads",json={"name":"Sample Clinic","city":"lahore"}).status_code==409
    assert call("POST","/leads",other,json={"name":"Sample Clinic","city":"lahore","email":"sales@example.test"}).status_code==201
    imports=call("POST","/leads/import",json={"leads":[{"name":"Sample Clinic","city":"Lahore"},{"name":"Other clinic","city":"Lahore","industry":"Dental clinics"}]})
    assert imports.json()=={"inserted":1,"skipped":1},imports.text
    duplicate=discovery.save_lead(uid,{"name":"Sample Clinic","company":"Sample Clinic","city":"Lahore","industry":"Dental clinics","email":None,"phone":None,"website":None,"source":"openstreetmap","source_ref":"https://www.openstreetmap.org/node/1","notes":""})
    assert duplicate["id"]==lid
    all_leads=call("GET","/leads").json()["leads"]
    assert len(all_leads)==2
    saved=next(l for l in all_leads if l["id"]==lid)
    assert saved["fit_score"]==88 and saved["score_kind"]=="rules"
    assert call("GET","/leads?limit=1").json()["total"]==2
    assert call("GET",f"/leads/{lid}",other).status_code==404
    assert call("POST",f"/leads/{lid}/notes",other,json={"text":"bad"}).status_code==404
    assert call("POST",f"/leads/{lid}/notes",json={"text":"Called office"}).status_code==201
    result=call("PATCH",f"/leads/{lid}",json={"stage":"meeting","follow_up_on":"2027-01-10"})
    assert result.status_code==200,result.text
    assert call("PATCH",f"/leads/{lid}",json={"stage":None}).status_code==422
    detail=call("GET",f"/leads/{lid}").json()
    assert {a["kind"] for a in detail["activity"]}=={"note","stage","follow_up"}
    assert detail["lead"]["follow_up_on"]=="2027-01-10"
    assert call("POST","/leads/bulk",other,json={"ids":[lid],"action":"stage","stage":"won"}).status_code==404
    ids=[l["id"] for l in all_leads]
    assert call("POST","/leads/bulk",json={"ids":[*ids,999999],"action":"stage","stage":"won"}).status_code==404
    assert call("POST","/leads/bulk",json={"ids":ids,"action":"stage","stage":"contacted"}).json()=={"affected":2,"skipped":0}
    assert call("POST","/leads/bulk",json={"ids":ids,"action":"draft"}).json()=={"affected":2,"skipped":0}
    assert call("POST","/leads/bulk",json={"ids":ids,"action":"draft"}).json()=={"affected":0,"skipped":2}
    outreach=call("GET",f"/leads/{lid}").json()["outreach"]
    assert len(outreach)==1 and outreach[0]["status"]=="draft" and not outreach[0]["sent_manually"]
    assert "Web design" in outreach[0]["body"]
    assert call("POST","/leads/bulk",json={"ids":ids,"action":"follow_up","follow_up_on":None}).json()["affected"]==1
    monkeypatch.setattr(crm,"model_analysis",lambda *args:{"score":91,"summary":"Listing is a dental clinic.","reasons":["Audience matches"],"next_step":"Confirm details."})
    res=call("POST",f"/leads/{lid}/analyze",json={})
    assert res.status_code==200,res.text
    assert res.json()["lead"]["fit_score"]==91 and res.json()["lead"]["score_kind"]=="ai"
    assert res.json()["lead"]["research"]["summary"]=="Listing is a dental clinic."
    assert call("PUT","/memory/location",json={"value":"Karachi"}).status_code==200
    current=call("GET",f"/leads/{lid}").json()["lead"]
    assert current["research"] is None and current["analysis_stale"] and current["score_kind"]=="rules"
    assert call("POST",f"/leads/{lid}/analyze",other,json={}).status_code==404
    def fail(*args): raise crm.llm_provider.ModelUnavailable()
    monkeypatch.setattr(crm,"model_analysis",fail)
    assert call("POST",f"/leads/{lid}/analyze",json={}).status_code==503
