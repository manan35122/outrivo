"""Account authentication: Argon2id passwords, expiring opaque bearer sessions."""
import asyncio
import hashlib
import logging
import os
import re
import secrets
import time
from collections import defaultdict, deque
from threading import BoundedSemaphore, Lock

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from psycopg.errors import UniqueViolation

from .db import get_pool
from .middleware import send_json

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger(__name__)
password_hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1)
hash_slots = BoundedSemaphore(4)
dummy_hash = password_hasher.hash(secrets.token_hex(32))
EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
TOKEN = re.compile(r"^[A-Za-z0-9_-]{43}$")
attempts = defaultdict(deque)
attempt_lock = Lock()
SESSION_SECONDS = 7 * 86400


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class SignUp(Credentials):
    name: str = Field(min_length=1, max_length=100)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


def normalize_email(value):
    email = value.strip().casefold()
    if not EMAIL.fullmatch(email):
        raise HTTPException(422, "Enter a valid email address.")
    return email


def limit_attempt(request, email):
    # Account-based and shared proxy-IP limits; never use caller-supplied forwarded headers.
    peer = request.client.host if request.client else "unknown"
    keys = [(f"ip:{peer}", 60), (f"account:{email}", 8)]
    now = time.monotonic()
    with attempt_lock:
        for key in list(attempts):
            while attempts[key] and attempts[key][0] <= now - 300:
                attempts[key].popleft()
            if not attempts[key]:
                del attempts[key]
        if len(attempts) > 10000 or any(len(attempts[k]) >= n for k, n in keys):
            raise HTTPException(429, "Too many attempts. Try again in five minutes.")
        for key, _ in keys:
            attempts[key].append(now)


def password_hash(password):
    if len(password) < 12:
        raise HTTPException(422, "Use at least 12 characters for your password.")
    with hash_slots:
        return password_hasher.hash(password)


def verify_password(stored, supplied):
    with hash_slots:
        try:
            return password_hasher.verify(stored or dummy_hash, supplied) and bool(stored)
        except VerificationError:
            return False


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def new_session(conn, user):
    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO data_scopes(id,account_id) VALUES (%s,%s) ON CONFLICT DO NOTHING", (user["id"],user["id"]))
    conn.execute("DELETE FROM app_sessions WHERE expires_at <= now()")
    conn.execute(
        "INSERT INTO app_sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + interval '7 days')",
        (digest(token), user["id"]),
    )
    return {"token": token, "expires_in": SESSION_SECONDS, "user": public_user(user)}


USER_FIELDS = "id,email,name,email_verified_at,google_sub,onboarding_completed_at,password_hash"

def public_user(row):
    return {**{key: row[key] for key in ("id", "email", "name")},
            "is_admin": bool(os.getenv("ADMIN_USER_ID")) and row["id"] == os.getenv("ADMIN_USER_ID"),
            "email_verified": bool(row.get("email_verified_at")),
            "google_linked": bool(row.get("google_sub")),
            "has_password": bool(row.get("password_hash")),
            "onboarding_complete": bool(row.get("onboarding_completed_at"))}


@router.post("/signup", status_code=201)
def signup(data: SignUp, request: Request, background: BackgroundTasks):
    email = normalize_email(data.email)
    limit_attempt(request, email)
    name = data.name.strip()
    if not name:
        raise HTTPException(422, "Enter your name.")
    hashed = password_hash(data.password)
    try:
        with get_pool().connection() as conn, conn.transaction():
            user = conn.execute(
                f"INSERT INTO app_users (id, email, name, password_hash) VALUES (%s,%s,%s,%s) RETURNING {USER_FIELDS}",
                ("acct_" + secrets.token_hex(16), email, name, hashed),
            ).fetchone()
            result = new_session(conn, user)
        # Transactional email is optional and cannot prevent account creation.
        from . import accounts
        if accounts.email_enabled():
            background.add_task(accounts.send_verification_after_signup, user["id"], user["email"])
        return result
    except UniqueViolation:
        raise HTTPException(409, "An account already exists. Sign in instead.")


@router.post("/login")
def login(data: Credentials, request: Request):
    email = normalize_email(data.email)
    limit_attempt(request, email)
    with get_pool().connection() as conn:
        user = conn.execute(f"SELECT {USER_FIELDS} FROM app_users WHERE email=%s", (email,)).fetchone()
    if not verify_password(user["password_hash"] if user else None, data.password):
        raise HTTPException(401, "Incorrect email or password.")
    with get_pool().connection() as conn, conn.transaction():
        return new_session(conn, user)


def load_session(token):
    if not TOKEN.fullmatch(token):
        return None
    with get_pool().connection() as conn:
        return conn.execute(
            """SELECT u.id,u.email,u.name,u.email_verified_at,u.google_sub,u.onboarding_completed_at,u.password_hash FROM app_sessions s JOIN app_users u ON u.id=s.user_id
            WHERE s.token_hash=%s AND s.expires_at>now()""", (digest(token),)
        ).fetchone()


def current_user(request: Request):
    user = getattr(request.state, "authenticated_user", None)
    if not user:
        raise HTTPException(401, "Please sign in.")
    return user


def user_id(user=Depends(current_user)):
    return user["id"]


@router.get("/me")
def me(user=Depends(current_user)):
    return {"user": user}


@router.post("/logout")
def logout(request: Request, user=Depends(current_user)):
    with get_pool().connection() as conn:
        conn.execute("DELETE FROM app_sessions WHERE token_hash=%s AND user_id=%s",
                     (digest(request.state.session_token), user["id"]))
    return {"ok": True}


@router.post("/password")
def change_password(data: PasswordChange, request: Request, user=Depends(current_user)):
    limit_attempt(request, user["email"])
    with get_pool().connection() as conn:
        row = conn.execute("SELECT password_hash FROM app_users WHERE id=%s", (user["id"],)).fetchone()
    if not row or not verify_password(row["password_hash"], data.current_password):
        raise HTTPException(403, "Incorrect current password.")
    hashed = password_hash(data.new_password)
    with get_pool().connection() as conn, conn.transaction():
        conn.execute("UPDATE app_users SET password_hash=%s WHERE id=%s", (hashed, user["id"]))
        conn.execute("DELETE FROM auth_action_tokens WHERE user_id=%s AND purpose='reset'", (user["id"],))
        conn.execute("DELETE FROM app_sessions WHERE user_id=%s AND token_hash<>%s",
                     (user["id"], digest(request.state.session_token)))
    return {"ok": True}


class AuthenticationMiddleware:
    """Authenticate before chat's rate/budget guard; never trust caller-provided IDs."""
    PUBLIC = {"/health", "/auth/login", "/auth/signup", "/auth/options", "/auth/google/start", "/auth/google/exchange", "/auth/reset/request", "/auth/reset/complete"}

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] == "OPTIONS" or scope["path"] in self.PUBLIC:
            await self.app(scope, receive, send)
            return
        raw = dict(scope.get("headers", [])).get(b"authorization", b"").decode("latin-1")
        token = raw[7:] if raw.startswith("Bearer ") else ""
        try:
            user = await asyncio.to_thread(load_session, token) if token else None
        except Exception:
            log.exception("session lookup failed")
            await send_json(send, 503, {"detail": "Authentication temporarily unavailable."})
            return
        if not user:
            await send_json(send, 401, {"detail": "Please sign in."})
            return
        scope.setdefault("state", {}).update(authenticated_user=public_user(user), session_token=token)
        await self.app(scope, receive, send)


def workspace_id(request: Request, user=Depends(current_user)):
    """Use an explicit team scope only for CRM routes. Recheck membership on every request."""
    scope = request.headers.get("x-outrivo-workspace", "")
    if not scope or scope == "personal":
        return user["id"]
    if not re.fullmatch(r"team_[0-9a-f]{32}", scope):
        raise HTTPException(400, "Invalid workspace.")
    if not user["email_verified"]:
        raise HTTPException(403, "Verify your email to access a team.")
    with get_pool().connection() as conn:
        if not conn.execute("SELECT 1 FROM team_members WHERE team_id=%s AND user_id=%s", (scope,user["id"])).fetchone():
            raise HTTPException(403, "You no longer have access to this team. Switch to Personal.")
    # No personal AI quota bypass or accidental sharing of private assistant context.
    if request.method == "POST" and (request.url.path.endswith("/analyze") or request.url.path == "/daily-plan"):
        raise HTTPException(403, "AI analysis and AI planning are personal-workspace features. Team task lists remain available.")
    return scope
