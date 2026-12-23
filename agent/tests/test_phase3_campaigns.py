"""Campaign sequence lifecycle, account isolation, templates and AI daily planning."""
from datetime import timedelta
from fastapi.testclient import TestClient

from app.main import app
from app import auth, campaigns, tools
from tests.test_workspace import register


def test_campaign_workflow(clean_db, monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    uid,h,_=register(client)
    _,other,_=register(client)
    today=campaigns.utc_today()
    def call(method,path,headers=h,expected=200,**kwargs):
        r=client.request(method,path,headers=headers,**kwargs)
        assert r.status_code==expected,(method,path,r.status_code,r.text)
        return r.json()
    call("PUT","/memory/business",json={"value":"Sample Studio"})
    call("PUT","/memory/offer",json={"value":"Website design"})
    t=call("POST","/campaign-templates",json={"name":"Intro","subject":"Hello {{company}}","body":"Hi {{name}}, from {{business}}. We offer {{offer}}."},expected=201)["id"]
    assert call("GET","/campaign-templates")["templates"][0]["id"]==t
    assert not call("GET","/campaign-templates",other)["templates"]
    call("PUT",f"/campaign-templates/{t}",other,expected=404,json={"name":"Bad","subject":"Hi","body":"Hi"})
    call("POST","/campaign-templates",expected=422,json={"name":"Invalid","subject":"Hi {{unknown}}","body":"Hello"})
    call("POST","/campaign-templates",expected=422,json={"name":"Invalid","subject":"Hi","body":"Hello {{name"})
    one=call("POST","/leads",expected=201,json={"name":"Sara","company":"Sample Clinic","city":"Lahore","email":"sample@example.test","follow_up_on":str(today)})["lead"]["id"]
    two=call("POST","/leads",expected=201,json={"name":"Other Clinic","city":"Karachi"})["lead"]["id"]
    foreign=call("POST","/leads",other,expected=201,json={"name":"Foreign lead"})["lead"]["id"]
    setup={"name":"Dental campaign","goal":"Book meetings","steps":[{"delay_days":0,"subject":"Hi {{company}}","body":"Hi {{name}}, from {{business}}. We offer {{offer}}."},{"delay_days":3,"subject":"Checking in","body":"Hello {{name}}."}]}
    cid=call("POST","/campaigns",expected=201,json=setup)["id"]
    call("GET",f"/campaigns/{cid}",other,expected=404)
    assert not call("GET","/campaigns",other)["campaigns"]
    call("POST",f"/campaigns/{cid}/enroll",json={"lead_ids":[one,foreign],"start_on":str(today)},expected=404)
    assert call("GET",f"/campaigns/{cid}")["campaign"]["recipients"]==0
    call("POST",f"/campaigns/{cid}/enroll",json={"lead_ids":[one,two],"start_on":str(today)})
    assert call("POST",f"/campaigns/{cid}/enroll",json={"lead_ids":[one],"start_on":str(today)})=={"enrolled":0,"skipped":1}
    c2=call("POST","/campaigns",expected=201,json={**setup,"name":"Overlap"})["id"]
    call("POST",f"/campaigns/{c2}/enroll",expected=409,json={"lead_ids":[one],"start_on":str(today)})
    call("PATCH",f"/campaigns/{cid}",expected=409,json={"steps":setup["steps"]})
    d=call("GET",f"/campaigns/{cid}");m=next(m for m in d["members"] if m["lead_id"]==one);n=next(m for m in d["members"] if m["lead_id"]==two);tid=m["task_id"]
    assert m["due_on"]==str(today) and m["position"]==1
    call("POST",f"/campaign-tasks/{tid}/draft",expected=409,json={})
    call("PATCH",f"/campaigns/{cid}",json={"status":"active"})
    plan=call("GET","/daily-plan")
    assert [i["kind"] for i in plan["items"]].count("campaign")==2
    assert [i["kind"] for i in plan["items"]].count("lead")==1
    assert not call("GET","/daily-plan",other)["items"]
    monkeypatch.setattr(campaigns,"model_plan",lambda items,collector:{"summary":"Start with due outreach.","order":["fake",items[-1]["key"],items[-1]["key"]]})
    p=call("POST","/daily-plan",json={"today":str(today)})
    assert p["guidance"]=="Start with due outreach." and p["items"][0]["key"]==plan["items"][-1]["key"]
    call("POST","/daily-plan",expected=429,json={"today":str(today)})
    call("POST",f"/campaign-tasks/{tid}/draft",other,expected=404,json={})
    draft=call("POST",f"/campaign-tasks/{tid}/draft",json={})["draft_id"]
    assert call("POST",f"/campaign-tasks/{tid}/draft",json={})=={"draft_id":draft,"created":False}
    drafts=call("GET",f"/outreach?draft_id={draft}")["outreach"]
    assert len(drafts)==1 and drafts[0]["subject"]=="Hi Sample Clinic" and "Sample Studio" in drafts[0]["body"]
    assert drafts[0]["campaign_sendable"] is True and drafts[0]["status"]=="draft"
    # Assistant drafting must not delete a campaign-linked draft.
    independent=tools.draft_outreach.invoke({"lead_id":one,"subject":"Unrelated","body":"Manual draft","channel":"email"},config={"configurable":{"user_id":uid,"thread_id":"test-thread"}})
    assert independent.get("outreach_id") and independent["outreach_id"]!=draft
    assert call("GET",f"/outreach?draft_id={draft}")["outreach"]
    call("PATCH",f"/campaigns/{cid}",json={"status":"paused"})
    assert call("GET",f"/outreach?draft_id={draft}")["outreach"][0]["campaign_sendable"] is False
    call("POST",f"/outreach/{draft}/sent",expected=409,json={"confirmed":True,"today":str(today)})
    assert call("GET",f"/outreach?draft_id={draft}")["outreach"][0]["status"]=="draft"
    call("PATCH",f"/campaigns/{cid}",json={"status":"active"})
    call("POST",f"/outreach/{draft}/sent",other,expected=404,json={"confirmed":True})
    call("POST",f"/outreach/{draft}/sent",json={"confirmed":True,"today":str(today)})
    call("POST",f"/outreach/{draft}/sent",expected=404,json={"confirmed":True})
    d=call("GET",f"/campaigns/{cid}")
    m=next(m for m in d["members"] if m["lead_id"]==one)
    assert m["position"]==2 and m["due_on"]==str(today+timedelta(days=3))
    assert d["campaign"]["sent"]==1 and d["campaign"]["contacted"]==1 and d["series"][-1]["sent"]==1
    assert call("GET",f"/leads/{one}")["lead"]["stage"]=="contacted"
    call("PATCH",f"/campaign-tasks/{m['task_id']}",json={"due_on":str(today+timedelta(days=5))})
    draft2=call("POST",f"/campaign-tasks/{m['task_id']}/draft",json={})["draft_id"]
    call("PATCH",f"/campaigns/{cid}/members/{m['id']}",json={"outcome":"won"})
    assert call("GET",f"/leads/{one}")["lead"]["stage"]=="won"
    call("POST",f"/outreach/{draft2}/sent",expected=409,json={"confirmed":True})
    call("POST",f"/campaign-tasks/{n['task_id']}/skip",json={"today":str(today)})
    d=call("GET",f"/campaigns/{cid}")
    n=next(m for m in d["members"] if m["lead_id"]==two)
    assert n["position"]==2 and d["campaign"]["wins"]==1 and d["campaign"]["replies"]==1
    # Deleting a campaign draft lets the same pending step recreate a draft.
    draft3=call("POST",f"/campaign-tasks/{n['task_id']}/draft",json={})["draft_id"]
    call("DELETE",f"/outreach/{draft3}",json={})
    assert call("POST",f"/campaign-tasks/{n['task_id']}/draft",json={})["created"] is True
    call("PATCH",f"/campaigns/{cid}",json={"status":"completed"})
    assert call("GET",f"/campaigns/{cid}")["campaign"]["status"]=="completed"
    assert not [i for i in call("GET","/daily-plan")["items"] if i["kind"]=="campaign"]
    call("PATCH",f"/campaigns/{cid}",expected=409,json={"status":"active"})
    call("DELETE",f"/campaign-templates/{t}",json={})
    assert len(call("GET",f"/campaigns/{cid}")["steps"])==2
