
"""FastAPI app exposing the Outrivo agent and leads API."""

import logging
import re
import threading
from contextlib import asynccontextmanager
from typing import Literal
from datetime import date
from fastapi import Response

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from psycopg.errors import UniqueViolation

from . import chat_service, auth, workspace, safety, accounts, crm, campaigns, teams, operations
from .db import get_pool
from .middleware import ChatGuardMiddleware, RequestContextMiddleware

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

LeadStage = Literal["new", "contacted", "replied", "meeting", "won", "lost"]

ID_PATTERN = re.compile(r"^[^\x00-\x1f\x7f]{1,128}$")


@asynccontextmanager
async def lifespan(app: FastAPI):
    threading.Thread(target=chat_service.warm_up, daemon=True).start()
    stop, monitor = operations.start_monitor()
    try:
        yield
    finally:
        stop.set()
        monitor.join(timeout=3)


app = FastAPI(title="Outrivo Agent API", lifespan=lifespan)

app.add_middleware(ChatGuardMiddleware)
app.add_middleware(auth.AuthenticationMiddleware)
app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://outrivo.vercel.app", "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)
app.include_router(auth.router)
app.include_router(accounts.router)
app.include_router(workspace.router)
app.include_router(crm.router)
app.include_router(campaigns.router)
app.include_router(teams.router)
app.include_router(operations.router)


# ------------------------------------------------------------------
# Request models
# ------------------------------------------------------------------

class ChatRequest(BaseModel):
    user_id: str
    thread_id: str
    message: str


class LeadCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    company: str | None = Field(default=None, max_length=200)
    industry: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    website: str | None = Field(default=None, max_length=500)
    source: str | None = Field(default="manual", max_length=80)
    stage: LeadStage = "new"
    notes: str | None = Field(default=None, max_length=2000)
    follow_up_on: date | None = None


class LeadUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=200)
    company: str | None = Field(default=None, max_length=200)
    industry: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)
    source: str | None = Field(default=None, max_length=80)
    website: str | None = Field(default=None, max_length=500)
    stage: LeadStage | None = None
    notes: str | None = Field(default=None, max_length=2000)
    follow_up_on: date | None = None


# ------------------------------------------------------------------
# User identification
# ------------------------------------------------------------------

get_user_id = auth.user_id


# ------------------------------------------------------------------
# Existing required endpoints
# ------------------------------------------------------------------

@app.get("/health", response_class=PlainTextResponse)
def health() -> str:
    return "ok"

@app.head("/health")
async def health_head():
    return Response(status_code=200)


@app.post("/chat")
def chat(req: ChatRequest, request: Request, uid: str = Depends(get_user_id), scope: str = Depends(auth.workspace_id)) -> dict:
    if req.user_id != uid:
        raise HTTPException(403, "Account mismatch.")
    tid = workspace.thread_name(uid,scope,req.thread_id)
    message = safety.redact(req.message)[0]
    with workspace.thread_lock(uid,tid):
        options = {"scope":scope} if scope != uid else {}
        result = chat_service.run_chat(uid, tid, message, request.state.request_id, **options)
        if result.get("error"):
            request.state.operation_failed = True
        else:
            workspace.record_turn(uid, tid, message, result["reply"], result.get("lead_previews"),
                                  result.get("revision"),result.get("draft_ref"))
    return result


# ------------------------------------------------------------------
# Leads API
# ------------------------------------------------------------------

@app.get("/leads")
def list_leads(
    user_id: str = Depends(auth.workspace_id),
    stage: LeadStage | None = None,
    search: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=200, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    conditions = ["user_id = %s"]
    params: list = [user_id]

    if stage:
        conditions.append("stage = %s")
        params.append(stage)

    if search and search.strip():
        conditions.append(
            "(name ILIKE %s OR company ILIKE %s OR email ILIKE %s "
            "OR industry ILIKE %s OR city ILIKE %s)"
        )
        term = f"%{search.strip()}%"
        params.extend([term] * 5)

    sql = f"""
        SELECT {crm.LEAD_FIELDS}
        FROM leads
        WHERE {" AND ".join(conditions)}
        ORDER BY updated_at DESC, id DESC
        LIMIT %s OFFSET %s
    """

    with get_pool().connection() as conn:
        rows = conn.execute(sql, [*params,limit,offset]).fetchall()
        total = conn.execute(f"SELECT count(*) AS n FROM leads WHERE {' AND '.join(conditions)}", params).fetchone()["n"]
        profile = crm.load_profile(conn,user_id)
    return {"total": total, "leads": [crm.present(row,profile) for row in rows]}


@app.post("/leads", status_code=201)
def create_lead(
    lead: LeadCreate,
    user_id: str = Depends(auth.workspace_id),
):
    if not lead.name.strip():
        raise HTTPException(status_code=422, detail="Lead name cannot be empty.")

    try:
        with get_pool().connection() as conn, conn.transaction():
            crm.lock_account(conn,user_id)
            fields = {k:(v.strip() or None) if isinstance(v,str) else v for k,v in lead.model_dump().items()}
            if crm.find_duplicate(conn,user_id,fields):
                raise HTTPException(409,"A matching lead already exists (email or business and city).")
            row = conn.execute(
                """
                INSERT INTO leads (
                    user_id, name, company, industry, city,
                    email, phone, source, website, stage, notes, follow_up_on
                )
                VALUES (
                    %(user_id)s, %(name)s, %(company)s, %(industry)s,
                    %(city)s, %(email)s, %(phone)s, %(source)s, %(website)s,
                    %(stage)s, %(notes)s, %(follow_up_on)s
                )
                RETURNING id, name, company, industry, city, email,
                          phone, source, source_ref, website, stage, notes, created_at, updated_at, follow_up_on
                """,
                {**fields, "user_id": user_id, "source": "manual"},
            ).fetchone()

    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="A lead with this email already exists.",
        )

    return {"lead": row}


@app.patch("/leads/{lead_id}")
def update_lead(
    lead_id: int,
    updates: LeadUpdate,
    user_id: str = Depends(auth.workspace_id),
):
    changes = updates.model_dump(exclude_unset=True)

    if not changes:
        raise HTTPException(
            status_code=400,
            detail="Provide at least one field to update.",
        )

    if "name" in changes and (
        changes["name"] is None or not changes["name"].strip()
    ):
        raise HTTPException(
            status_code=422,
            detail="Lead name cannot be empty.",
        )

    if "stage" in changes and changes["stage"] is None:
        raise HTTPException(422,"Choose a valid stage.")
    changes = {k:(v.strip() or None) if isinstance(v,str) else v for k,v in changes.items()}
    allowed_fields = {
        "name", "company", "industry", "city", "email",
        "phone", "website", "stage", "notes", "follow_up_on",
    }

    if not set(changes).issubset(allowed_fields):
        raise HTTPException(status_code=400, detail="Invalid fields.")

    assignments = [f"{field} = %s" for field in changes]
    values = list(changes.values())

    sql = f"""
        UPDATE leads
        SET {", ".join(assignments)}, updated_at = now()
        WHERE id = %s AND user_id = %s
        RETURNING id, name, company, industry, city, email,
                  phone, source, source_ref, website, stage, notes, created_at, updated_at, follow_up_on
    """

    try:
        with get_pool().connection() as conn, conn.transaction():
            crm.lock_account(conn,user_id)
            before = crm.owned(conn,user_id,lead_id,True)
            if any(k in changes and changes[k] != before[k] for k in ("email","name","company","city")):
                if crm.find_duplicate(conn,user_id,{**before,**changes},lead_id):
                    raise HTTPException(409,"A matching lead already exists (email or business and city).")
            row = conn.execute(
                sql,
                [*values, lead_id, user_id],
            ).fetchone()
            crm.track_changes(conn,user_id,before,row)
    except UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="A lead with this email already exists.",
        )

    if not row:
        raise HTTPException(status_code=404, detail="Lead not found.")

    return {"lead": row}


@app.delete("/leads/{lead_id}")
def delete_lead(
    lead_id: int,
    user_id: str = Depends(auth.workspace_id),
):
    with get_pool().connection() as conn, conn.transaction():
        crm.lock_account(conn,user_id)
        row = conn.execute(
            """
            DELETE FROM leads
            WHERE id = %s AND user_id = %s
            RETURNING id
            """,
            (lead_id, user_id),
        ).fetchone()

    if not row:
        raise HTTPException(status_code=404, detail="Lead not found.")

    return {"deleted": True, "lead_id": row["id"]}
