"""Separate team CRM scope; the signed-in account remains the security principal."""
import secrets
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from .auth import current_user, normalize_email
from .db import get_pool

router = APIRouter(prefix="/teams", tags=["teams"])


class TeamProfile(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    offer: str = Field(default="", max_length=200)
    target_market: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=100)


class Invite(BaseModel):
    email: str = Field(min_length=3, max_length=254)


def profile(data):
    name = data.name.strip()
    if not name:
        raise HTTPException(422, "Enter a team name.")
    return (name, data.offer.strip(), data.target_market.strip(), data.location.strip())


def lock(conn, uid):
    conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))", (uid,))


def member(conn, tid, uid, owner=False):
    row = conn.execute("""SELECT t.id,t.name,t.offer,t.target_market,t.location,t.owner_id,
        CASE WHEN t.owner_id=%s THEN 'owner' ELSE 'member' END AS role
        FROM teams t WHERE t.id=%s AND EXISTS(
            SELECT 1 FROM team_members m WHERE m.team_id=t.id AND m.user_id=%s)""",
        (uid,tid,uid)).fetchone()
    if not row:
        raise HTTPException(404, "Team not found or membership removed.")
    if owner and row["owner_id"] != uid:
        raise HTTPException(403, "Team owner access required.")
    return row


@router.get("")
def list_teams(user=Depends(current_user)):
    uid = user["id"]
    with get_pool().connection() as conn:
        rows = conn.execute("""SELECT t.id,t.name,CASE WHEN t.owner_id=%s THEN 'owner' ELSE 'member' END AS role
            FROM teams t JOIN team_members m ON m.team_id=t.id WHERE m.user_id=%s ORDER BY t.name,t.id""",(uid,uid)).fetchall()
        invites = conn.execute("""SELECT i.id,t.name AS team_name,i.expires_at FROM team_invites i
            JOIN teams t ON t.id=i.team_id WHERE i.email=%s AND i.expires_at>now() ORDER BY i.id DESC""",(user["email"],)).fetchall() if user["email_verified"] else []
    return {"teams":rows,"invites":invites}


@router.post("",status_code=201)
def create_team(data:TeamProfile,user=Depends(current_user)):
    uid = user["id"]
    if not user["email_verified"]:
        raise HTTPException(403,"Verify your email before creating a team.")
    tid = "team_"+secrets.token_hex(16)
    name,offer,target,location = profile(data)
    with get_pool().connection() as conn,conn.transaction():
        lock(conn,uid)
        if conn.execute("SELECT count(*) AS n FROM teams WHERE owner_id=%s",(uid,)).fetchone()["n"]>=5:
            raise HTTPException(409,"You can own up to five teams.")
        conn.execute("INSERT INTO teams(id,name,owner_id,offer,target_market,location) VALUES (%s,%s,%s,%s,%s,%s)",
                     (tid,name,uid,offer,target,location))
        conn.execute("INSERT INTO data_scopes(id,team_id) VALUES (%s,%s)",(tid,tid))
        conn.execute("INSERT INTO team_members(team_id,user_id) VALUES (%s,%s)",(tid,uid))
    return {"id":tid}


@router.get("/{tid}")
def detail(tid:str,user=Depends(current_user)):
    with get_pool().connection() as conn:
        team=member(conn,tid,user["id"])
        members=conn.execute("""SELECT u.id,u.name,CASE WHEN t.owner_id=u.id THEN 'owner' ELSE 'member' END AS role,m.joined_at
            FROM team_members m JOIN teams t ON t.id=m.team_id JOIN app_users u ON u.id=m.user_id
            WHERE m.team_id=%s ORDER BY (t.owner_id=u.id) DESC,u.name""",(tid,)).fetchall()
        invites=conn.execute("SELECT id,email,expires_at FROM team_invites WHERE team_id=%s AND expires_at>now() ORDER BY id DESC",(tid,)).fetchall() if team["role"]=="owner" else []
    return {"team":team,"members":members,"invites":invites}


@router.patch("/{tid}")
def edit(tid:str,data:TeamProfile,user=Depends(current_user)):
    with get_pool().connection() as conn,conn.transaction():
        lock(conn,tid)
        member(conn,tid,user["id"],True)
        conn.execute("UPDATE teams SET name=%s,offer=%s,target_market=%s,location=%s WHERE id=%s",(*profile(data),tid))
    return {"ok":True}


@router.post("/{tid}/invites",status_code=201)
def invite(tid:str,data:Invite,user=Depends(current_user)):
    email=normalize_email(data.email)
    with get_pool().connection() as conn,conn.transaction():
        lock(conn,tid)
        member(conn,tid,user["id"],True)
        if conn.execute("""SELECT 1 FROM team_members m JOIN app_users u ON u.id=m.user_id
            WHERE m.team_id=%s AND u.email=%s""",(tid,email)).fetchone():
            raise HTTPException(409,"That account is already a member.")
        conn.execute("DELETE FROM team_invites WHERE team_id=%s AND expires_at<=now()",(tid,))
        size=conn.execute("""SELECT (SELECT count(*) FROM team_members WHERE team_id=%s)
            +(SELECT count(*) FROM team_invites WHERE team_id=%s AND email<>%s) AS n""",(tid,tid,email)).fetchone()["n"]
        if size>=25: raise HTTPException(409,"Team limit: 25 members and outstanding invitations.")
        conn.execute("""INSERT INTO team_invites(team_id,email) VALUES (%s,%s)
            ON CONFLICT(team_id,email) DO UPDATE SET expires_at=now()+interval '7 days'""",(tid,email))
    return {"ok":True}


@router.delete("/{tid}/invites/{iid}")
def revoke(tid:str,iid:int,user=Depends(current_user)):
    with get_pool().connection() as conn,conn.transaction():
        lock(conn,tid)
        member(conn,tid,user["id"],True)
        conn.execute("DELETE FROM team_invites WHERE team_id=%s AND id=%s",(tid,iid))
    return {"ok":True}


@router.post("/invitations/{iid}/accept")
def accept(iid:int,user=Depends(current_user)):
    if not user["email_verified"]:
        raise HTTPException(403,"Verify the invited email address first.")
    uid=user["id"]
    with get_pool().connection() as conn,conn.transaction():
        row=conn.execute("SELECT team_id FROM team_invites WHERE id=%s AND email=%s AND expires_at>now()",(iid,user["email"])).fetchone()
        if not row: raise HTTPException(404,"Invitation not found or expired.")
        tid=row["team_id"]
        lock(conn,tid)
        lock(conn,uid)
        if conn.execute("SELECT count(*) AS n FROM team_members WHERE user_id=%s",(uid,)).fetchone()["n"]>=25:
            raise HTTPException(409,"You can join up to 25 teams.")
        if not conn.execute("DELETE FROM team_invites WHERE id=%s AND email=%s AND expires_at>now() RETURNING id",(iid,user["email"])).fetchone():
            raise HTTPException(404,"Invitation not found or expired.")
        conn.execute("INSERT INTO team_members(team_id,user_id) VALUES (%s,%s) ON CONFLICT DO NOTHING",(tid,uid))
    return {"id":tid}


@router.delete("/{tid}/members/{uid}")
def remove(tid:str,uid:str,user=Depends(current_user)):
    with get_pool().connection() as conn,conn.transaction():
        lock(conn,tid)
        team=member(conn,tid,user["id"],owner=uid!=user["id"])
        if team["owner_id"]==uid: raise HTTPException(409,"The team owner cannot leave or be removed.")
        conn.execute("DELETE FROM team_members WHERE team_id=%s AND user_id=%s",(tid,uid))
    return {"ok":True}
