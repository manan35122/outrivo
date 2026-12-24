"""Owner-only operational controls, support conversations, and minimal error telemetry."""
import logging
import queue
import re
from collections import defaultdict
from datetime import datetime, timezone
from threading import Event, Thread
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from .auth import current_user
from .db import get_pool

log = logging.getLogger(__name__)
router = APIRouter(tags=["operations"])
events = queue.Queue(maxsize=2000)
ROUTES = {"dashboard","today","assistant","leads","campaigns","outreach","history","admin","settings","teams","support","owner","login","signup","onboarding","other"}


def observe(scope, status, elapsed_ms, rid, failed=False):
    # Never store URLs, query strings, IPs, tokens, request bodies, or exception text.
    route = getattr(scope.get("route"), "path", None) or "unmatched"
    if scope.get("path") == "/health" or route in ("/admin/control","/telemetry"):
        return
    route = route if re.fullmatch(r"/[a-z0-9_/{}/-]{0,120}",route) else "unmatched"
    now = datetime.now(timezone.utc)
    try:
        events.put_nowait((now,scope.get("method","GET")+" "+route,status,max(0,elapsed_ms),rid,failed or status>=500 or status==0))
    except queue.Full:
        pass  # Monitoring cannot block or crash customer requests.


def flush():
    batch=[]
    while len(batch)<500:
        try: batch.append(events.get_nowait())
        except queue.Empty: break
    if not batch: return
    grouped=defaultdict(lambda:[0,0,0])
    errors=[]
    for stamp,route,status,ms,rid,failed in batch:
        key=(stamp.replace(minute=0,second=0,microsecond=0),route)
        row=grouped[key]; row[0]+=1; row[1]+=int(failed); row[2]+=ms
        if failed:
            errors.append((stamp,"api",route,"http_failure" if status>=500 else "request_failed",rid,status))
    try:
        with get_pool().connection(timeout=2) as conn,conn.transaction():
            with conn.cursor() as cur:
                cur.executemany("""INSERT INTO api_hourly_metrics(hour,route,requests,failures,latency_ms)
                    VALUES (%s,%s,%s,%s,%s) ON CONFLICT(hour,route) DO UPDATE SET
                    requests=api_hourly_metrics.requests+excluded.requests,
                    failures=api_hourly_metrics.failures+excluded.failures,
                    latency_ms=api_hourly_metrics.latency_ms+excluded.latency_ms""",[(h,r,*v) for (h,r),v in grouped.items()])
                if errors:
                    cur.executemany("INSERT INTO service_errors(created_at,source,route,code,request_id,status) VALUES (%s,%s,%s,%s,%s,%s)",errors)
            conn.execute("DELETE FROM api_hourly_metrics WHERE hour<now()-interval '30 days'")
            conn.execute("DELETE FROM service_errors WHERE created_at<now()-interval '30 days'")
            conn.execute("DELETE FROM service_errors WHERE id IN (SELECT id FROM service_errors ORDER BY id DESC OFFSET 10000)")
    except Exception:
        log.warning("Operational metrics batch could not be persisted; see host logs.")


def start_monitor():
    stop=Event()
    def worker():
        while not stop.wait(15):
            flush()
        flush()
    thread=Thread(target=worker,daemon=True,name="operational-metrics")
    thread.start()
    return stop,thread


def owner(user=Depends(current_user)):
    if not user.get("is_admin"):
        raise HTTPException(403,"Platform owner access required.")
    return user


class Ticket(BaseModel):
    category: Literal["bug","feedback","question"]
    subject: str = Field(min_length=1,max_length=120)
    message: str = Field(min_length=1,max_length=2000)


class Reply(BaseModel):
    message: str = Field(min_length=1,max_length=2000)


class TicketStatus(BaseModel):
    status: Literal["open","in_progress","resolved"]


def required(value):
    value=value.strip()
    if not value: raise HTTPException(422,"Enter a message or subject.")
    return value


def ticket(conn,tid,user,admin=False,lock=False):
    result=conn.execute("""SELECT t.id,t.category,t.subject,t.message,t.status,t.created_at,t.updated_at,
        u.name AS requester,u.email AS requester_email FROM support_tickets t JOIN app_users u ON u.id=t.user_id
        WHERE t.id=%s AND (%s OR t.user_id=%s)""" + (" FOR UPDATE OF t" if lock else ""),
        (tid,admin,user["id"])).fetchone()
    if not result: raise HTTPException(404,"Ticket not found.")
    return result


@router.get("/support")
def support_list(user=Depends(current_user)):
    with get_pool().connection() as conn:
        rows=conn.execute("""SELECT id,category,subject,status,created_at,updated_at FROM support_tickets
            WHERE user_id=%s ORDER BY updated_at DESC LIMIT 100""",(user["id"],)).fetchall()
    return {"tickets":rows}


@router.post("/support",status_code=201)
def support_create(data:Ticket,user=Depends(current_user)):
    with get_pool().connection() as conn,conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s,0))",("support:"+user["id"],))
        n=conn.execute("SELECT count(*) AS n FROM support_tickets WHERE user_id=%s AND created_at>now()-interval '24 hours'",(user["id"],)).fetchone()["n"]
        if n>=5: raise HTTPException(429,"You can submit up to five tickets a day.")
        row=conn.execute("""INSERT INTO support_tickets(user_id,category,subject,message) VALUES (%s,%s,%s,%s) RETURNING id""",
                         (user["id"],data.category,required(data.subject),required(data.message))).fetchone()
    return row


def detail(conn,tid,user,admin=False):
    t=ticket(conn,tid,user,admin)
    replies=conn.execute("SELECT id,from_admin,message,created_at FROM support_replies WHERE ticket_id=%s ORDER BY id LIMIT 200",(tid,)).fetchall()
    return {"ticket":t,"replies":replies}


@router.get("/support/{tid}")
def support_detail(tid:int,user=Depends(current_user)):
    with get_pool().connection() as conn: return detail(conn,tid,user)


def add_reply(tid,data,user,admin):
    with get_pool().connection() as conn,conn.transaction():
        t=ticket(conn,tid,user,admin,True)
        if t["status"]=="resolved": raise HTTPException(409,"This ticket is resolved. Ask for help in a new ticket.")
        count=conn.execute("SELECT count(*) AS n FROM support_replies WHERE ticket_id=%s",(tid,)).fetchone()["n"]
        if count>=200: raise HTTPException(409,"Ticket conversation is full. Open a new ticket.")
        rate=conn.execute("""SELECT count(*) AS n FROM support_replies WHERE ticket_id=%s AND from_admin=%s
            AND created_at>now()-interval '1 minute'""",(tid,admin)).fetchone()["n"]
        if rate>=5: raise HTTPException(429,"Please wait a minute before adding another reply.")
        conn.execute("INSERT INTO support_replies(ticket_id,from_admin,message) VALUES (%s,%s,%s)",(tid,admin,required(data.message)))
        conn.execute("UPDATE support_tickets SET updated_at=now() WHERE id=%s",(tid,))
    return {"ok":True}


@router.post("/support/{tid}/replies")
def customer_reply(tid:int,data:Reply,user=Depends(current_user)):
    return add_reply(tid,data,user,False)


@router.get("/admin/support")
def inbox(status:Literal["open","in_progress","resolved","all"]="open",user=Depends(owner)):
    with get_pool().connection() as conn:
        rows=conn.execute("""SELECT t.id,t.category,t.subject,t.status,t.created_at,t.updated_at,u.name AS requester
            FROM support_tickets t JOIN app_users u ON u.id=t.user_id
            WHERE (%s='all' OR t.status=%s) ORDER BY t.updated_at DESC LIMIT 100""",(status,status)).fetchall()
    return {"tickets":rows}


@router.get("/admin/support/{tid}")
def owner_detail(tid:int,user=Depends(owner)):
    with get_pool().connection() as conn: return detail(conn,tid,user,True)


@router.post("/admin/support/{tid}/replies")
def owner_reply(tid:int,data:Reply,user=Depends(owner)):
    return add_reply(tid,data,user,True)


@router.patch("/admin/support/{tid}")
def owner_status(tid:int,data:TicketStatus,user=Depends(owner)):
    with get_pool().connection() as conn,conn.transaction():
        ticket(conn,tid,user,True,True)
        conn.execute("UPDATE support_tickets SET status=%s,updated_at=now() WHERE id=%s",(data.status,tid))
    return {"ok":True}


class ClientReport(BaseModel):
    source: Literal["browser","proxy"]
    route: str = Field(max_length=40)
    code: Literal["render_error","backend_unavailable","gateway_error"]
    request_id: str | None = Field(default=None,max_length=12)


@router.post("/telemetry",status_code=202)
def client_report(data:ClientReport,user=Depends(current_user)):
    # A global rate limit plus a retained-record cap. No user identifiers
    # or untrusted error messages are persisted in telemetry.
    if data.route not in ROUTES or (data.request_id and not re.fullmatch(r"[0-9a-f]{12}",data.request_id)):
        raise HTTPException(422,"Invalid report.")
    # A bounded queue handles API errors; frontend reports are capped at six per minute globally.
    with get_pool().connection() as conn,conn.transaction():
        conn.execute("SELECT pg_advisory_xact_lock(hashtextextended('client-telemetry',0))")
        count=conn.execute("SELECT count(*) AS n FROM service_errors WHERE source IN ('browser','proxy') AND created_at>now()-interval '1 minute'").fetchone()["n"]
        if count>=6: raise HTTPException(429,"Report limit reached.")
        conn.execute("INSERT INTO service_errors(source,route,code,request_id) VALUES (%s,%s,%s,%s)",(data.source,data.route,data.code,data.request_id))
    return {"ok":True}


@router.get("/admin/control")
def control(user=Depends(owner)):
    with get_pool().connection() as conn:
        stats=conn.execute("""SELECT (SELECT count(*) FROM app_users) AS accounts,
            (SELECT count(*) FROM app_users WHERE email_verified_at IS NOT NULL) AS verified,
            (SELECT count(*) FROM app_users WHERE created_at>now()-interval '7 days') AS new_accounts,
            (SELECT count(*) FROM teams) AS teams,
            (SELECT count(*) FROM leads WHERE user_id IN (SELECT id FROM data_scopes)) AS leads,
            (SELECT count(*) FROM campaigns WHERE status='active') AS active_campaigns,
            (SELECT count(*) FROM outreach WHERE user_id IN (SELECT id FROM data_scopes) AND sent_manually) AS confirmed_sends,
            (SELECT count(*) FROM support_tickets WHERE status<>'resolved') AS open_tickets,
            (SELECT count(*) FROM usage_log WHERE user_id IN (SELECT id FROM app_users) AND created_at>now()-interval '7 days') AS ai_turns,
            (SELECT coalesce(sum(tokens_in+tokens_out),0) FROM usage_log WHERE user_id IN (SELECT id FROM app_users) AND created_at>now()-interval '7 days') AS tokens,
            (SELECT coalesce(sum(cost_usd),0) FROM usage_log WHERE user_id IN (SELECT id FROM app_users) AND created_at>now()-interval '7 days') AS estimated_cost""").fetchone()
        metrics=conn.execute("""SELECT coalesce(sum(requests),0) AS requests,coalesce(sum(failures),0) AS failures,
            round(coalesce(sum(latency_ms)::numeric/nullif(sum(requests),0),0)) AS avg_ms,max(hour) AS latest
            FROM api_hourly_metrics WHERE hour>=date_trunc('hour',now())-interval '23 hours'""").fetchone()
        hourly=conn.execute("""WITH hours AS (SELECT generate_series(date_trunc('hour',now())-interval '23 hours',date_trunc('hour',now()),interval '1 hour') AS hour)
            SELECT h.hour,coalesce(sum(m.requests),0) AS requests,coalesce(sum(m.failures),0) AS failures,
            round(coalesce(sum(m.latency_ms)::numeric/nullif(sum(m.requests),0),0)) AS avg_ms
            FROM hours h LEFT JOIN api_hourly_metrics m ON m.hour=h.hour GROUP BY h.hour ORDER BY h.hour""").fetchall()
        errors=conn.execute("SELECT id,created_at,source,route,code,status,request_id FROM service_errors ORDER BY id DESC LIMIT 50").fetchall()
        routes=conn.execute("""SELECT route,sum(requests) AS requests,sum(failures) AS failures,
            round(sum(latency_ms)::numeric/nullif(sum(requests),0)) AS avg_ms FROM api_hourly_metrics
            WHERE hour>=date_trunc('hour',now())-interval '23 hours' GROUP BY route ORDER BY sum(failures) DESC,sum(requests) DESC LIMIT 12""").fetchall()
        models=conn.execute("""SELECT m->>'provider' AS provider,m->>'model' AS model,CASE
            WHEN m->>'error_type' IN ('RateLimitError','TooManyRequestsResponseError') THEN 'rate limited'
            WHEN m->>'error_type' IN ('NotFoundError','NotFoundResponseError') THEN 'endpoint unavailable'
            WHEN m->>'error_type' ILIKE '%timeout%' THEN 'timeout'
            ELSE m->>'status' END AS status,count(*) AS calls
            FROM usage_log CROSS JOIN LATERAL jsonb_array_elements(model_usage) m
            WHERE created_at>now()-interval '7 days' AND user_id IN (SELECT id FROM app_users) GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 50""").fetchall()
    return {"stats":stats,"metrics":metrics,"hourly":hourly,"errors":errors,"routes":routes,"models":models}
