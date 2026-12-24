"""Exercise team scoping, invitation security, support and telemetry on disposable Postgres."""
from fastapi.testclient import TestClient
from app import auth, operations, campaigns
from app.main import app
from app.db import get_pool
from tests.test_workspace import register


def test_team_isolation(clean_db, monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    uid,h,email=register(client)
    mid,m,member_email=register(client)
    xid,x,_=register(client)
    def call(method,path,headers=h,expected=200,**kwargs):
        r=client.request(method,path,headers=headers,**kwargs)
        assert r.status_code==expected,(method,path,r.status_code,r.text)
        return r.json()
    profile={"name":"Team Studio","offer":"Web design","target_market":"Dental clinics","location":"Lahore"}
    call("POST","/teams",expected=403,json=profile)
    with get_pool().connection() as conn:
        conn.execute("UPDATE app_users SET email_verified_at=now() WHERE id=ANY(%s)",([uid,mid,xid],))
    tid=call("POST","/teams",expected=201,json=profile)["id"]
    th={**h,"X-Outrivo-Workspace":tid};tm={**m,"X-Outrivo-Workspace":tid};tx={**x,"X-Outrivo-Workspace":tid}
    personal=call("POST","/leads",expected=201,json={"name":"Personal lead"})["lead"]["id"]
    lead=call("POST","/leads",th,201,json={"name":"Dental Office","email":"test@example.test","follow_up_on":str(campaigns.utc_today())})["lead"]["id"]
    assert call("GET","/leads",th)["total"]==1
    assert call("GET","/leads")["total"]==1
    call("GET",f"/leads/{personal}",th,404)
    call("GET",f"/leads/{lead}",h,404)
    call("GET","/leads",tx,403)
    call("POST",f"/teams/{tid}/invites",expected=201,json={"email":member_email})
    invitation=call("GET","/teams",m)["invites"][0]["id"]
    assert call("GET","/teams",x)["invites"]==[]
    call("POST",f"/teams/invitations/{invitation}/accept",x,404,json={})
    call("POST",f"/teams/invitations/{invitation}/accept",m,200,json={})
    call("POST",f"/teams/invitations/{invitation}/accept",m,404,json={})
    assert call("GET","/dashboard",tm)["total"]==1
    call("PATCH",f"/teams/{tid}",m,403,json=profile)
    call("POST",f"/teams/{tid}/invites",m,403,json={"email":email})
    call("PATCH",f"/leads/{lead}",tm,json={"stage":"contacted"})
    assert call("GET",f"/leads/{lead}",th)["lead"]["stage"]=="contacted"
    t=call("POST","/campaign-templates",tm,201,json={"name":"Shared intro","subject":"Hello {{company}}","body":"Hi {{name}} from {{business}}."})["id"]
    assert call("GET","/campaign-templates",th)["templates"][0]["id"]==t
    assert not call("GET","/campaign-templates",m)["templates"]
    cid=call("POST","/campaigns",th,201,json={"name":"Shared campaign","steps":[{"delay_days":0,"subject":"Hello","body":"Hi {{name}} from {{business}}."}]})["id"]
    call("POST",f"/campaigns/{cid}/enroll",tm,json={"lead_ids":[lead],"start_on":str(campaigns.utc_today())})
    call("PATCH",f"/campaigns/{cid}",tm,json={"status":"active"})
    task=call("GET",f"/campaigns/{cid}",th)["members"][0]["task_id"]
    oid=call("POST",f"/campaign-tasks/{task}/draft",tm,json={})["draft_id"]
    assert "Team Studio" in call("GET",f"/outreach?draft_id={oid}",th)["outreach"][0]["body"]
    assert not call("GET","/outreach",m)["outreach"]
    assert call("GET","/daily-plan",tm)["items"]
    call("POST","/daily-plan",tm,403,json={})
    call("POST",f"/leads/{lead}/analyze",tm,403,json={})
    call("PUT","/memory/business",tm,json={"value":"Private member business"})
    assert call("GET","/memory",m)["facts"]["business"]=="Private member business"
    call("DELETE",f"/teams/{tid}/members/{uid}",h,409)
    call("DELETE",f"/teams/{tid}/members/{mid}")
    call("GET","/leads",tm,403)
    assert call("GET","/leads",th)["total"]==1


def test_support_and_monitoring(clean_db,monkeypatch):
    auth.attempts.clear()
    client=TestClient(app)
    uid,h,_=register(client)
    other,m,_=register(client)
    monkeypatch.setenv("ADMIN_USER_ID",uid)
    def call(method,path,headers=m,expected=200,**kwargs):
        r=client.request(method,path,headers=headers,**kwargs)
        assert r.status_code==expected,(method,path,r.status_code,r.text)
        return r.json()
    call("GET","/admin/control",m,403)
    call("GET","/admin/support",m,403)
    t=call("POST","/support",m,201,json={"category":"feedback","subject":"A feature","message":"Our feedback"})["id"]
    call("GET",f"/support/{t}",h,404)
    assert call("GET",f"/support/{t}")["ticket"]["subject"]=="A feature"
    assert call("GET","/admin/support",h)["tickets"][0]["id"]==t
    call("POST",f"/admin/support/{t}/replies",m,403,json={"message":"fake"})
    call("POST",f"/admin/support/{t}/replies",h,json={"message":"Thanks for the feedback"})
    assert call("GET",f"/support/{t}")["replies"][0]["from_admin"]
    call("POST",f"/support/{t}/replies",json={"message":"Thank you"})
    call("PATCH",f"/admin/support/{t}",h,json={"status":"resolved"})
    call("POST",f"/support/{t}/replies",expected=409,json={"message":"Another reply"})
    call("POST","/telemetry",m,202,json={"source":"browser","route":"leads","code":"render_error"})
    call("POST","/telemetry",m,422,json={"source":"browser","route":"private secret","code":"render_error"})
    operations.observe({"path":"/private?secret=bad","method":"GET"},503,100,"123456789abc")
    while not operations.events.empty(): operations.flush()
    data=call("GET","/admin/control",h)
    assert data["stats"]["accounts"]==2 and data["stats"]["open_tickets"]==0
    assert data["metrics"]["failures"]>=1
    assert any(e["source"]=="browser" for e in data["errors"])
    assert any(e["request_id"]=="123456789abc" and e["route"]=="GET unmatched" for e in data["errors"])
    assert "secret=bad" not in str(data)
