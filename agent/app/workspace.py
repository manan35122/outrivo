"""Authenticated CRM, outreach, conversation history and business settings."""
import json
import re
import threading
from contextlib import contextmanager
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from typing import Literal
from datetime import date
from psycopg.errors import UniqueViolation

from .auth import user_id, current_user, workspace_id
from .db import get_pool
from . import crm, campaigns
from . import memory, discovery, safety

router = APIRouter(tags=["workspace"])
STAGES = ("new", "contacted", "replied", "meeting", "won", "lost")


@router.get("/dashboard")
def dashboard(user=Depends(current_user), uid: str = Depends(workspace_id)):
    with get_pool().connection() as conn:
        stages = {s: 0 for s in STAGES}
        for row in conn.execute("SELECT stage,count(*) AS n FROM leads WHERE user_id=%s GROUP BY stage",(uid,)).fetchall():
            stages[row["stage"]] = row["n"]
        outreach = conn.execute("SELECT count(*) FILTER (WHERE status='draft') AS drafts, count(*) FILTER (WHERE sent_manually) AS sent FROM outreach WHERE user_id=%s",(uid,)).fetchone()
        usage = conn.execute("SELECT count(*) AS turns,coalesce(sum(tokens_in),0) AS tokens_in,coalesce(sum(tokens_out),0) AS tokens_out,coalesce(sum(cost_usd),0) AS cost FROM usage_log WHERE user_id=%s",(uid,)).fetchone()
        recent = conn.execute("SELECT id,name,company,stage,city,updated_at,source FROM leads WHERE user_id=%s ORDER BY updated_at DESC LIMIT 5",(uid,)).fetchall()
        # UTC calendar buckets match the daily token limit; zero-fill unused days.
        daily_usage = conn.execute("""
            WITH bounds AS (SELECT (now() AT TIME ZONE 'UTC')::date AS today),
            days AS (SELECT today - i AS day FROM bounds CROSS JOIN generate_series(0,29) AS g(i)),
            daily AS (
                SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
                    count(*) AS turns, sum(tokens_in) AS tokens_in, sum(tokens_out) AS tokens_out
                FROM usage_log CROSS JOIN bounds
                WHERE user_id=%s
                  AND created_at >= (today - 29)::timestamp AT TIME ZONE 'UTC'
                  AND created_at < (today + 1)::timestamp AT TIME ZONE 'UTC'
                GROUP BY 1
            )
            SELECT days.day::text AS date, coalesce(daily.turns,0) AS turns,
                coalesce(daily.tokens_in,0) AS tokens_in, coalesce(daily.tokens_out,0) AS tokens_out
            FROM days LEFT JOIN daily USING (day) ORDER BY days.day
        """, (uid,)).fetchall()
        # Keep the empty legacy field for clients during a rolling deployment.
        # Model/provider names must never leave the backend for regular accounts.
        models = []
        if user.get("is_admin") and uid == user["id"]:
            models = conn.execute("""SELECT m->>'provider' AS provider,m->>'model' AS model,count(*) AS calls
                FROM usage_log CROSS JOIN LATERAL jsonb_array_elements(model_usage) m
                WHERE user_id=%s AND m->>'status'='returned' GROUP BY 1,2 ORDER BY 3 DESC""",(uid,)).fetchall()
    return {"stages": stages, "total": sum(stages.values()), **outreach, "usage": usage,
            "daily_usage": daily_usage, "recent": recent, "models": models}


def thread_name(uid, scope, tid):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", tid):
        raise HTTPException(422, "Invalid conversation ID.")
    return tid if uid == scope else f"{scope}:{tid}"


_locks = {}
_lock_guard = threading.Lock()


@contextmanager
def thread_lock(uid, tid):
    # The API runs one threaded worker. Never hold a database connection across inference.
    key = (uid,tid)
    with _lock_guard:
        if key in _locks:
            raise HTTPException(409,"This chat is busy. Please try again shortly.")
        _locks[key] = True
    try:
        yield
    finally:
        with _lock_guard:
            _locks.pop(key, None)


@router.get("/threads")
def threads(uid: str = Depends(user_id), scope: str = Depends(workspace_id)):
    prefix = "" if scope == uid else scope + ":"
    with get_pool().connection() as conn:
        rows = conn.execute("""SELECT substr(thread_id,%s) AS thread_id,title,updated_at
            FROM workspace_threads WHERE user_id=%s AND
            CASE WHEN %s::text='' THEN strpos(thread_id,':')=0 ELSE starts_with(thread_id,%s) END
            ORDER BY updated_at DESC LIMIT 100""",(len(prefix)+1,uid,prefix,prefix)).fetchall()
    return {"threads": rows}


@router.delete("/threads/{thread_id}")
def delete_thread(thread_id: str, uid: str = Depends(user_id), scope: str = Depends(workspace_id)):
    from .chat_service import thread_key
    from langgraph.checkpoint.postgres import PostgresSaver
    tid = thread_name(uid,scope,thread_id)
    with thread_lock(uid,tid), get_pool().connection() as conn, conn.transaction():
        row = conn.execute("DELETE FROM workspace_threads WHERE user_id=%s AND thread_id=%s RETURNING thread_id",
                           (uid,tid)).fetchone()
        if not row:
            raise HTTPException(404,"Conversation not found.")
        PostgresSaver(conn).delete_thread(thread_key(uid,tid))
    return {"ok": True}


@router.get("/threads/{thread_id}")
def thread(thread_id: str, uid: str = Depends(user_id), scope: str = Depends(workspace_id)):
    public_id = thread_id
    thread_id = thread_name(uid,scope,thread_id)
    with get_pool().connection() as conn:
        row = conn.execute("SELECT thread_id,title,updated_at FROM workspace_threads WHERE user_id=%s AND thread_id=%s",(uid,thread_id)).fetchone()
        if not row:
            raise HTTPException(404,"Conversation not found.")
        turns = conn.execute("SELECT id,message,reply,created_at FROM workspace_turns WHERE user_id=%s AND thread_id=%s ORDER BY id DESC LIMIT 200",(uid,thread_id)).fetchall()
    for turn in turns:
        if turn["reply"].startswith(PREVIEW_PREFIX):
            payload = json.loads(turn["reply"][len(PREVIEW_PREFIX):])
            turn["reply"] = payload["reply"]
            for key in ("lead_previews","draft_ref","revision"):
                if key in payload:
                    turn[key] = payload[key]
    row["thread_id"] = public_id
    return {"thread": row, "turns": list(reversed(turns))}


# Versioned envelope in the existing text column keeps old conversations readable.
PREVIEW_PREFIX = "\x1eoutrivo-preview-v1:"

def record_turn(uid, tid, message, reply, previews=None, revision=None, draft_ref=None):
    reply = safety.redact(reply)[0].replace("\x1e", "")
    if previews or revision or draft_ref:
        payload = {"reply":reply,"lead_previews":previews,"revision":revision,"draft_ref":draft_ref}
        reply = PREVIEW_PREFIX + json.dumps({k:v for k,v in payload.items() if v is not None})
    message = safety.redact(message)[0]
    if safety.looks_like_injection(message):
        message = safety.REMOVED_MESSAGE
    with get_pool().connection() as conn, conn.transaction():
        conn.execute("""INSERT INTO workspace_threads(user_id,thread_id,title) VALUES (%s,%s,%s)
            ON CONFLICT (user_id,thread_id) DO UPDATE SET updated_at=now()""",(uid,tid,message[:80]))
        conn.execute("INSERT INTO workspace_turns(user_id,thread_id,message,reply) VALUES (%s,%s,%s,%s)",(uid,tid,message,reply))


@router.get("/outreach")
def outreach_list(draft_id: int | None = Query(default=None,ge=1),uid: str = Depends(workspace_id)):
    with get_pool().connection() as conn:
        rows=conn.execute("""SELECT o.xmin::text AS version,o.id,o.lead_id,o.channel,o.subject,o.body,o.status,o.sent_manually,o.created_at,o.sent_at,
            l.name,l.company,l.email,l.phone,l.source,o.campaign_task_id,c.id AS campaign_id,c.name AS campaign_name,
            CASE WHEN o.campaign_task_id IS NULL THEN true ELSE
              t.status='pending' AND m.status='active' AND c.status='active' AND l.stage IN ('new','contacted') END AS campaign_sendable
            FROM outreach o JOIN leads l ON l.id=o.lead_id AND l.user_id=o.user_id
            LEFT JOIN campaign_tasks t ON t.id=o.campaign_task_id
            LEFT JOIN campaign_members m ON m.id=t.member_id LEFT JOIN campaigns c ON c.id=m.campaign_id AND c.user_id=o.user_id
            WHERE o.user_id=%s AND (%s::bigint IS NULL OR o.id=%s) ORDER BY o.created_at DESC LIMIT 200""",(uid,draft_id,draft_id)).fetchall()
    return {"outreach": rows}


class Draft(BaseModel):
    lead_id: int
    channel: Literal["email","whatsapp","linkedin"] = "email"
    subject: str = Field(default="",max_length=150)
    body: str = Field(min_length=1,max_length=1500)


@router.post("/outreach", status_code=201)
def create_draft(data: Draft, uid: str=Depends(workspace_id)):
    if not data.body.strip() or (data.channel=="email" and not data.subject.strip()):
        raise HTTPException(422,"Enter a subject and message.")
    with get_pool().connection() as conn, conn.transaction():
        crm.lock_account(conn,uid)
        if not conn.execute("SELECT id FROM leads WHERE id=%s AND user_id=%s",(data.lead_id,uid)).fetchone():
            raise HTTPException(404,"Lead not found.")
        row=conn.execute("INSERT INTO outreach(user_id,lead_id,channel,subject,body) VALUES (%s,%s,%s,%s,%s) RETURNING id",
            (uid,data.lead_id,data.channel,data.subject.strip(),data.body.strip())).fetchone()
    return row


class DraftUpdate(BaseModel):
    version: str | None = Field(default=None,max_length=32)
    subject: str = Field(default="",max_length=150)
    body: str = Field(min_length=1,max_length=1500)


@router.patch("/outreach/{oid}")
def update_draft(oid:int,data:DraftUpdate,uid:str=Depends(workspace_id)):
    if not data.body.strip():
        raise HTTPException(422,"Enter a message.")
    with get_pool().connection() as conn:
        row=conn.execute("""UPDATE outreach SET subject=%s,body=%s WHERE id=%s AND user_id=%s AND status='draft'
            AND (channel<>'email' OR length(trim(%s))>0) AND (%s::text IS NULL OR xmin::text=%s) RETURNING id""",
            (data.subject.strip(),data.body.strip(),oid,uid,data.subject,data.version,data.version)).fetchone()
    if not row: raise HTTPException(409,"Draft changed or no longer editable. Reopen Outreach to check the latest version and subject.")
    return row


@router.delete("/outreach/{oid}")
def delete_draft(oid:int,uid:str=Depends(workspace_id)):
    with get_pool().connection() as conn,conn.transaction():
        crm.lock_account(conn,uid)
        row=conn.execute("DELETE FROM outreach WHERE id=%s AND user_id=%s AND status='draft' RETURNING id",(oid,uid)).fetchone()
    if not row: raise HTTPException(404,"Draft not found.")
    return {"ok":True}


class SentConfirmation(BaseModel):
    confirmed: Literal[True]
    today: date | None = None


@router.post("/outreach/{oid}/sent")
def mark_sent(oid:int,data:SentConfirmation,uid:str=Depends(workspace_id)):
    with get_pool().connection() as conn, conn.transaction():
        crm.lock_account(conn,uid)
        row=conn.execute("""UPDATE outreach SET status='sent',sent_manually=true,sent_at=now()
            WHERE id=%s AND user_id=%s AND status='draft' RETURNING lead_id,campaign_task_id""",(oid,uid)).fetchone()
        if not row: raise HTTPException(404,"Draft not found.")
        if row["campaign_task_id"] is not None:
            campaigns.confirm_campaign_send(conn,uid,row["campaign_task_id"],data.today)
        moved=conn.execute("UPDATE leads SET stage='contacted',updated_at=now() WHERE id=%s AND user_id=%s AND stage='new' RETURNING id",(row["lead_id"],uid)).fetchone()
        if moved: crm.activity(conn,uid,moved["id"],"stage","New → Contacted")
    return {"ok":True,"note":"Marked sent by you; no message was transmitted by Outrivo."}


@router.get("/memory")
def memories(uid:str=Depends(user_id)):
    return {"facts":memory.load_memories(uid),"allowed_keys":memory.ALLOWED_KEYS}


class Fact(BaseModel):
    value:str=Field(max_length=200)


@router.put("/memory/{key}")
def store_fact(key:str,data:Fact,uid:str=Depends(user_id)):
    import json
    facts=memory.parse_facts(json.dumps({key:data.value}))
    if key not in facts: raise HTTPException(422,"Use a supported business fact without secrets or contacts.")
    memory.save_facts(uid,facts)
    return {"ok":True}


@router.delete("/memory/{key}")
def remove_fact(key:str,uid:str=Depends(user_id)):
    with get_pool().connection() as conn:
        conn.execute("DELETE FROM user_memories WHERE user_id=%s AND key=%s",(uid,key))
    return {"ok":True}


@router.get("/discovery/options")
def options(uid:str=Depends(user_id)):
    return {"cities":list(discovery.CITIES),"categories":[{"id":k,"label":v[0]} for k,v in discovery.CATEGORIES.items()],"attribution":discovery.ATTRIBUTION}


@router.get("/discovery")
def discover(city:str=Query(max_length=50),category:str=Query(max_length=50),uid:str=Depends(user_id)):
    try: return {"leads":discovery.search_public(city,category),"attribution":discovery.ATTRIBUTION}
    except discovery.DiscoveryError as exc: raise HTTPException(503,str(exc))


class ImportLead(BaseModel):
    name:str=Field(min_length=1,max_length=200)
    company:str|None=Field(default=None,max_length=200)
    industry:str|None=Field(default=None,max_length=120)
    city:str|None=Field(default=None,max_length=100)
    email:str|None=Field(default=None,max_length=320)
    phone:str|None=Field(default=None,max_length=50)
    website:str|None=Field(default=None,max_length=500)
    notes:str|None=Field(default=None,max_length=2000)


class ImportBatch(BaseModel):
    leads:list[ImportLead]=Field(min_length=1,max_length=100)


@router.post("/leads/import")
def import_leads(data:ImportBatch,uid:str=Depends(workspace_id)):
    inserted=0
    skipped=0
    with get_pool().connection() as conn,conn.transaction():
        crm.lock_account(conn,uid)
        for lead in data.leads:
            fields={k:(v.strip() or None) if isinstance(v,str) else v for k,v in lead.model_dump().items()}
            if not fields["name"] or crm.find_duplicate(conn,uid,fields):
                skipped+=1; continue
            row=conn.execute("""INSERT INTO leads(user_id,name,company,industry,city,email,phone,website,notes,source)
                VALUES (%(uid)s,%(name)s,%(company)s,%(industry)s,%(city)s,%(email)s,%(phone)s,%(website)s,%(notes)s,'csv')
                ON CONFLICT DO NOTHING RETURNING id""",{**fields,"uid":uid}).fetchone()
            inserted+=bool(row); skipped+=not bool(row)
    return {"inserted":inserted,"skipped":skipped}


class SavePublic(BaseModel):
    city:str=Field(max_length=50)
    category:str=Field(max_length=50)
    source_refs:list[str]=Field(min_length=1,max_length=15)


@router.post("/discovery/save")
def save_public(data:SavePublic,uid:str=Depends(workspace_id)):
    try: leads=discovery.search_public(data.city,data.category)
    except discovery.DiscoveryError as exc: raise HTTPException(503,str(exc))
    selected=set(data.source_refs)
    if not selected.issubset({lead["source_ref"] for lead in leads}):
        raise HTTPException(422,"Refresh the public search results and select available listings.")
    return {"leads":[discovery.save_lead(uid,lead) for lead in leads if lead["source_ref"] in selected]}

@router.get("/admin/overview")
def admin_overview(user=Depends(current_user)):
    if not user.get("is_admin"):
        raise HTTPException(403,"Owner access required.")
    with get_pool().connection() as conn:
        stats=conn.execute("""SELECT (SELECT count(*) FROM app_users) AS accounts,
            (SELECT count(*) FROM leads WHERE user_id IN (SELECT id FROM app_users)) AS leads,
            (SELECT count(*) FROM outreach WHERE user_id IN (SELECT id FROM app_users) AND status='draft') AS drafts,
            (SELECT count(*) FROM usage_log WHERE user_id IN (SELECT id FROM app_users)) AS turns""").fetchone()
        models=conn.execute("""SELECT m->>'provider' AS provider,m->>'model' AS model,count(*) AS calls
            FROM usage_log CROSS JOIN LATERAL jsonb_array_elements(model_usage) m
            WHERE m->>'status'='returned' AND user_id IN (SELECT id FROM app_users) GROUP BY 1,2 ORDER BY 3 DESC""").fetchall()
    return {"stats":stats,"models":models}
