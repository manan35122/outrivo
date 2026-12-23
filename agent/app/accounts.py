"""Optional identity providers and account onboarding; no outreach emails are sent here."""
import json
import logging
import os
import secrets
from urllib.parse import urlencode, urlsplit

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from psycopg.errors import UniqueViolation

from . import auth, memory
from .db import get_pool

router = APIRouter(prefix="/auth", tags=["accounts"])
log = logging.getLogger(__name__)
PROFILE_KEYS = ("business", "offer", "target_market", "location", "tone", "goals")


def web_origin():
    origin = os.getenv("PUBLIC_WEB_URL", "https://outrivo.vercel.app").rstrip("/")
    parsed = urlsplit(origin)
    if (parsed.scheme, parsed.netloc, parsed.path, parsed.query, parsed.fragment) == ("http", "localhost:3000", "", "", ""):
        return origin
    if parsed.scheme != "https" or not parsed.hostname or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
        raise RuntimeError("PUBLIC_WEB_URL must be an HTTPS origin")
    return origin


def google_credentials():
    # Dashboard-pasted values can end in a newline or space. These characters
    # are not part of an OAuth client ID or secret.
    return (os.getenv("GOOGLE_CLIENT_ID", "").strip(),
            os.getenv("GOOGLE_CLIENT_SECRET", "").strip())


def google_enabled():
    client_id, client_secret = google_credentials()
    return bool(client_id and client_secret)


def email_enabled():
    return bool(os.getenv("RESEND_API_KEY") and os.getenv("AUTH_EMAIL_FROM"))


@router.get("/options")
def options():
    return {"google": google_enabled(), "email": email_enabled()}


class GoogleStart(BaseModel):
    state: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    challenge: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    nonce: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


class GoogleExchange(BaseModel):
    code: str = Field(min_length=1, max_length=4096)
    verifier: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    nonce: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/google/start")
def google_start(data: GoogleStart):
    client_id, client_secret = google_credentials()
    if not client_id or not client_secret:
        raise HTTPException(503, "Google sign-in is not configured.")
    return {"url": "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": client_id, "redirect_uri": web_origin() + "/api/auth/google/callback",
        "response_type": "code", "scope": "openid email profile", "state": data.state,
        "nonce": data.nonce, "code_challenge": data.challenge, "code_challenge_method": "S256", "prompt": "select_account",
    })}


def google_identity(data: GoogleExchange):
    client_id, client_secret = google_credentials()
    if not client_id or not client_secret:
        raise HTTPException(503, "Google sign-in is not configured.")
    try:
        from google.oauth2 import id_token
        from google.auth.transport.requests import Request as GoogleRequest
        response = httpx.post("https://oauth2.googleapis.com/token", data={
            "code": data.code, "client_id": client_id,
            "client_secret": client_secret, "redirect_uri": web_origin() + "/api/auth/google/callback",
            "grant_type": "authorization_code", "code_verifier": data.verifier,
        }, timeout=10)
        response.raise_for_status()
        class BoundedGoogleRequest(GoogleRequest):
            def __call__(self, *args, **kwargs):
                kwargs["timeout"] = 10
                return super().__call__(*args, **kwargs)
        claims = id_token.verify_oauth2_token(response.json()["id_token"], BoundedGoogleRequest(), client_id)
        if claims.get("nonce") != data.nonce or claims.get("email_verified") is not True or not claims.get("sub"):
            raise ValueError("Invalid identity claims")
        email = auth.normalize_email(claims["email"])
        sub = str(claims["sub"])
        if len(sub) > 255:
            raise ValueError("Invalid subject")
        # Google is authoritative for Gmail and hosted Workspace identities.
        # Other Google accounts still use a stable sub, but must verify email separately.
        authoritative = email.endswith("@gmail.com") or bool(claims.get("hd"))
        return sub, email, (str(claims.get("name", "")).strip()[:100] or email.split("@")[0][:100]), authoritative
    except HTTPException:
        raise
    except Exception:
        # Never log Google codes, ID tokens, or provider response bodies.
        log.warning("Google identity validation failed")
        raise HTTPException(400, "Google sign-in could not be verified. Try again.")


@router.post("/google/exchange")
def google_exchange(data: GoogleExchange, request: Request):
    auth.limit_attempt(request, "google:" + auth.digest(data.code))
    sub, email, name, verified = google_identity(data)
    with get_pool().connection() as conn, conn.transaction():
        user = conn.execute(f"SELECT {auth.USER_FIELDS} FROM app_users WHERE google_sub=%s", (sub,)).fetchone()
        if user:
            return auth.new_session(conn, user)
        # Never silently connect an existing password account by matching email.
        if conn.execute("SELECT id FROM app_users WHERE email=%s", (email,)).fetchone():
            raise HTTPException(409, "Sign in with your existing password, then connect Google in Settings.")
        try:
            user = conn.execute(f"""INSERT INTO app_users(id,email,name,google_sub,email_verified_at)
                VALUES (%s,%s,%s,%s,CASE WHEN %s THEN now() ELSE NULL END) RETURNING {auth.USER_FIELDS}""",
                ("acct_" + secrets.token_hex(16), email, name, sub, verified)).fetchone()
        except UniqueViolation:
            raise HTTPException(409, "Account already exists. Sign in again or connect Google in Settings.")
        return auth.new_session(conn, user)


@router.post("/google/link")
def google_link(data: GoogleExchange, request: Request, user=Depends(auth.current_user)):
    auth.limit_attempt(request, user["email"])
    sub, email, _, verified = google_identity(data)
    if email != user["email"]:
        raise HTTPException(409, "Choose the Google account with your Outrivo email address.")
    try:
        with get_pool().connection() as conn, conn.transaction():
            row = conn.execute(f"""UPDATE app_users SET google_sub=%s,
                email_verified_at=CASE WHEN %s THEN coalesce(email_verified_at,now()) ELSE email_verified_at END
                WHERE id=%s AND (google_sub IS NULL OR google_sub=%s) RETURNING {auth.USER_FIELDS}""",
                (sub, verified, user["id"], sub)).fetchone()
            if not row:
                raise HTTPException(409, "A different Google identity is already connected.")
    except UniqueViolation:
        raise HTTPException(409, "This Google identity is already connected to another account.")
    return {"user": auth.public_user(row)}


def deliver(email, purpose, token):
    subject = "Verify your Outrivo email" if purpose == "verify" else "Reset your Outrivo password"
    page = "verify-email" if purpose == "verify" else "reset-password"
    link = f"{web_origin()}/{page}#token={token}"
    text = f"{subject}\n\nOpen this one-time link: {link}\n\nIf you didn't request this, you can ignore it."
    sender = os.environ["AUTH_EMAIL_FROM"]
    result = httpx.post("https://api.resend.com/emails", headers={"Authorization": "Bearer " + os.environ["RESEND_API_KEY"]},
                        json={"from": sender, "to": [email], "subject": subject, "text": text}, timeout=10)
    result.raise_for_status()


def issue_email(uid, email, purpose):
    token = secrets.token_urlsafe(32)
    lifetime = 86400 if purpose == "verify" else 1800
    with get_pool().connection() as conn, conn.transaction():
        # Rotate a previous action only after a cooldown; concurrent requests cannot flood mail.
        row = conn.execute("""INSERT INTO auth_action_tokens(token_hash,user_id,purpose,expires_at)
            VALUES (%s,%s,%s,now() + %s * interval '1 second')
            ON CONFLICT(user_id,purpose) DO UPDATE SET token_hash=excluded.token_hash,
            created_at=now(),expires_at=excluded.expires_at
            WHERE auth_action_tokens.created_at < now() - interval '60 seconds' RETURNING token_hash""",
            (auth.digest(token), uid, purpose, lifetime)).fetchone()
    if not row:
        return False
    try:
        deliver(email, purpose, token)
    except Exception:
        log.warning("Account email delivery failed (%s)", purpose)
        with get_pool().connection() as conn:
            conn.execute("DELETE FROM auth_action_tokens WHERE token_hash=%s", (auth.digest(token),))
        raise HTTPException(503, "Email could not be delivered. Try again later.")
    return True


def send_verification_after_signup(uid, email):
    try:
        issue_email(uid, email, "verify")
    except Exception:
        log.warning("Initial verification email could not be issued")


@router.post("/verification/request")
def request_verification(request: Request, user=Depends(auth.current_user)):
    if user["email_verified"]:
        return {"ok": True, "already_verified": True}
    if not email_enabled():
        raise HTTPException(503, "Email delivery is not configured.")
    auth.limit_attempt(request, user["email"])
    if not issue_email(user["id"], user["email"], "verify"):
        raise HTTPException(429, "Wait one minute before requesting another link.")
    return {"ok": True}


class ActionToken(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


@router.post("/verification/complete")
def verify_email(data: ActionToken, user=Depends(auth.current_user)):
    with get_pool().connection() as conn, conn.transaction():
        row = conn.execute("""DELETE FROM auth_action_tokens WHERE token_hash=%s AND user_id=%s
            AND purpose='verify' AND expires_at>now() RETURNING user_id""", (auth.digest(data.token), user["id"])).fetchone()
        if not row:
            raise HTTPException(400, "This link is invalid, expired, or belongs to a different account.")
        updated = conn.execute(f"UPDATE app_users SET email_verified_at=coalesce(email_verified_at,now()) WHERE id=%s RETURNING {auth.USER_FIELDS}", (user["id"],)).fetchone()
    return {"user": auth.public_user(updated)}


class ResetRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


def send_reset_if_eligible(email):
    try:
        with get_pool().connection() as conn:
            row = conn.execute("SELECT id,email FROM app_users WHERE email=%s AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL", (email,)).fetchone()
        if row:
            issue_email(row["id"], row["email"], "reset")
    except Exception:
        log.warning("Account recovery email could not be issued")


@router.post("/reset/request")
def request_reset(data: ResetRequest, request: Request, background: BackgroundTasks):
    if not email_enabled():
        raise HTTPException(503, "Email recovery is not configured.")
    email = auth.normalize_email(data.email)
    auth.limit_attempt(request, email)
    background.add_task(send_reset_if_eligible, email)
    return {"ok": True, "message": "If a verified password account exists, a reset link will be sent."}


class ResetComplete(ActionToken):
    password: str = Field(min_length=12, max_length=128)


@router.post("/reset/complete")
def reset_password(data: ResetComplete, request: Request):
    auth.limit_attempt(request, "reset:" + auth.digest(data.token))
    hashed = auth.password_hash(data.password)
    with get_pool().connection() as conn, conn.transaction():
        row = conn.execute("""DELETE FROM auth_action_tokens WHERE token_hash=%s AND purpose='reset'
            AND expires_at>now() RETURNING user_id""", (auth.digest(data.token),)).fetchone()
        if not row:
            raise HTTPException(400, "This reset link is invalid or expired.")
        conn.execute("UPDATE app_users SET password_hash=%s WHERE id=%s", (hashed, row["user_id"]))
        conn.execute("DELETE FROM app_sessions WHERE user_id=%s", (row["user_id"],))
    return {"ok": True}


class Profile(BaseModel):
    business: str = Field(default="", max_length=200)
    offer: str = Field(default="", max_length=200)
    target_market: str = Field(default="", max_length=200)
    location: str = Field(default="", max_length=200)
    tone: str = Field(default="", max_length=200)
    goals: str = Field(default="", max_length=200)
    skip: bool = False


@router.get("/onboarding")
def onboarding(user=Depends(auth.current_user)):
    return {"facts": {k: v for k, v in memory.load_memories(user["id"]).items() if k in PROFILE_KEYS}, "complete": user["onboarding_complete"]}


@router.post("/onboarding")
def save_onboarding(data: Profile, user=Depends(auth.current_user)):
    raw = {k: getattr(data, k).strip() for k in PROFILE_KEYS if getattr(data, k).strip()}
    if not data.skip and not all(k in raw for k in ("business", "offer", "target_market")):
        raise HTTPException(422, "Enter your business, offer, and target customer, or skip for now.")
    facts = memory.parse_facts(json.dumps(raw)) if not data.skip else {}
    if not data.skip and set(raw) != set(facts):
        raise HTTPException(422, "Business details must not include passwords, secrets, emails or phone numbers.")
    with get_pool().connection() as conn, conn.transaction():
        for key, value in facts.items():
            conn.execute("""INSERT INTO user_memories(user_id,key,value) VALUES (%s,%s,%s)
                ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value,updated_at=now()""", (user["id"], key, value))
        row = conn.execute(f"UPDATE app_users SET onboarding_completed_at=now() WHERE id=%s RETURNING {auth.USER_FIELDS}", (user["id"],)).fetchone()
    return {"user": auth.public_user(row)}
