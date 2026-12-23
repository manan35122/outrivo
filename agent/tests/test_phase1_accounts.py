"""Phase 1 account lifecycle tests; all external identity/email calls are mocked."""
import uuid
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
from app import accounts, auth
from app.db import get_pool
from app.main import app

PASSWORD = "Strong test passphrase 123!"
NEW_PASSWORD = "New test passphrase 456!"


def signup(client):
    email = f"{uuid.uuid4().hex}@example.test"
    response = client.post("/auth/signup", json={"name": "Account Owner", "email": email, "password": PASSWORD})
    assert response.status_code == 201, response.text
    data = response.json()
    return data["user"], {"Authorization": "Bearer " + data["token"]}


def test_onboarding_preserves_existing_data_and_isolates_profile(clean_db):
    auth.attempts.clear()
    client = TestClient(app)
    user, h = signup(client)
    other, h2 = signup(client)
    assert not user["onboarding_complete"]
    assert client.post("/auth/onboarding", json={"business": "Studio"}).status_code == 401
    assert client.post("/auth/onboarding", headers=h, json={"business": "Studio"}).status_code == 422
    data = {"business": "Studio", "offer": "Web design", "target_market": "Dental clinics", "location": "Lahore", "tone": "Warm", "goals": "Five meetings"}
    assert client.post("/auth/onboarding", headers=h, json={**data, "offer": "contact@example.test"}).status_code == 422
    response = client.post("/auth/onboarding", headers=h, json=data)
    assert response.status_code == 200, response.text
    assert response.json()["user"]["onboarding_complete"]
    assert client.get("/memory", headers=h).json()["facts"] == data
    assert client.get("/auth/onboarding", headers=h).json() == {"facts": data, "complete": True}
    assert client.get("/auth/onboarding", headers=h2).json() == {"facts": {}, "complete": False}
    assert client.post("/auth/onboarding", headers=h2, json={"skip": True}).json()["user"]["onboarding_complete"]
    assert client.get("/auth/me", headers=h).json()["user"]["id"] == user["id"]


def test_email_verify_reset_replay_expiry_and_session_revocation(clean_db, monkeypatch):
    auth.attempts.clear()
    monkeypatch.setenv("RESEND_API_KEY", "test-only")
    monkeypatch.setenv("AUTH_EMAIL_FROM", "Outrivo <sender@example.test>")
    deliveries = []
    monkeypatch.setattr(accounts, "deliver", lambda *args: deliveries.append(args))
    client = TestClient(app)
    user, h = signup(client)
    _, h2 = signup(client)
    email = user["email"]
    assert not user["email_verified"]
    assert len(deliveries) == 2
    to, purpose, token = deliveries[0]
    assert to == email and purpose == "verify"
    deliveries.clear()
    assert client.post("/auth/reset/request", json={"email": email}).status_code == 200
    assert not deliveries  # Reset never claims unverified legacy accounts.
    assert client.post("/auth/verification/request", headers=h).status_code == 429
    assert client.post("/auth/verification/complete", headers=h2, json={"token": token}).status_code == 400
    assert client.post("/auth/verification/complete", headers=h, json={"token": token}).json()["user"]["email_verified"]
    assert client.post("/auth/verification/complete", headers=h, json={"token": token}).status_code == 400
    assert client.post("/auth/reset/request", json={"email": "missing@example.test"}).json()["message"].startswith("If a verified")
    assert not deliveries
    assert client.post("/auth/reset/request", json={"email": email}).status_code == 200
    _, purpose, expired = deliveries.pop()
    assert purpose == "reset"
    with get_pool().connection() as conn:
        conn.execute("UPDATE auth_action_tokens SET expires_at=now()-interval '1 second', created_at=now()-interval '2 minutes' WHERE user_id=%s AND purpose='reset'", (user["id"],))
    assert client.post("/auth/reset/complete", json={"token": expired, "password": NEW_PASSWORD}).status_code == 400
    assert client.post("/auth/reset/request", json={"email": email}).status_code == 200
    _, _, reset = deliveries.pop()
    assert client.post("/auth/reset/complete", json={"token": reset, "password": NEW_PASSWORD}).status_code == 200
    assert client.get("/auth/me", headers=h).status_code == 401
    assert client.get("/auth/me", headers=h2).status_code == 200
    assert client.post("/auth/reset/complete", json={"token": reset, "password": NEW_PASSWORD}).status_code == 400
    assert client.post("/auth/login", json={"email": email, "password": PASSWORD}).status_code == 401
    assert client.post("/auth/login", json={"email": email, "password": NEW_PASSWORD}).status_code == 200


def test_google_new_account_returning_account_and_explicit_link(clean_db, monkeypatch):
    auth.attempts.clear()
    client = TestClient(app)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-secret")
    payload = {"code": "mock-code", "verifier": "a" * 43, "nonce": "b" * 43}
    start = client.post("/auth/google/start", json={"state": "c"*43, "challenge": "d"*43, "nonce": "b"*43})
    assert start.status_code == 200
    params = parse_qs(urlsplit(start.json()["url"]).query)
    assert params["scope"] == ["openid email profile"] and params["code_challenge_method"] == ["S256"]
    google_email = f"{uuid.uuid4().hex}@gmail.com"
    monkeypatch.setattr(accounts, "google_identity", lambda data: ("google-sub-one", google_email, "Google User", True))
    first = client.post("/auth/google/exchange", json=payload)
    assert first.status_code == 200, first.text
    u = first.json()["user"]
    assert u["email_verified"] and u["google_linked"] and not u["has_password"]
    assert not u["onboarding_complete"]
    assert client.post("/auth/google/exchange", json=payload).json()["user"]["id"] == u["id"]
    local, h = signup(client)
    monkeypatch.setattr(accounts, "google_identity", lambda data: ("google-sub-two", local["email"], "Local", False))
    assert client.post("/auth/google/exchange", json=payload).status_code == 409
    assert client.post("/auth/google/link", json=payload).status_code == 401
    assert client.post("/auth/google/link", headers=h, json=payload).json()["user"]["google_linked"]
    assert client.post("/auth/google/exchange", json=payload).json()["user"]["id"] == local["id"]
    assert client.post("/auth/login", json={"email": local["email"], "password": PASSWORD}).status_code == 200
    monkeypatch.setattr(accounts, "google_identity", lambda data: ("google-sub-three", "different@example.test", "Different", False))
    assert client.post("/auth/google/link", headers=h, json=payload).status_code == 409


def test_optional_providers_fail_closed(clean_db, monkeypatch):
    auth.attempts.clear()
    for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "RESEND_API_KEY", "AUTH_EMAIL_FROM"):
        monkeypatch.delenv(name, raising=False)
    client = TestClient(app)
    assert client.get("/auth/options").json() == {"google": False, "email": False}
    assert client.post("/auth/google/start", json={"state": "c"*43, "challenge": "d"*43, "nonce": "b"*43}).status_code == 503
    _, h = signup(client)
    assert client.post("/auth/verification/request", headers=h).status_code == 503
    assert client.post("/auth/reset/request", json={"email": "missing@example.test"}).status_code == 503

def test_google_identity_checks_nonce_verified_and_subject(monkeypatch):
    import httpx
    from google.oauth2 import id_token
    from fastapi import HTTPException
    import pytest

    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client\n")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", " test-secret\n")
    calls = []
    def post(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, json={"id_token": "mock"}, request=httpx.Request("POST", url))
    monkeypatch.setattr(accounts.httpx, "post", post)
    data = accounts.GoogleExchange(code="one-time-code", verifier="a"*43, nonce="b"*43)
    claims = {"nonce": "b"*43, "email_verified": True, "sub": "google-stable-sub", "email": "person@gmail.com", "name": "Person"}
    def verify(token, req, audience):
        assert token == "mock" and audience == "test-client"
        return claims
    monkeypatch.setattr(id_token, "verify_oauth2_token", verify)
    assert accounts.google_identity(data) == ("google-stable-sub", "person@gmail.com", "Person", True)
    assert calls[0][1]["data"]["code_verifier"] == "a"*43
    assert calls[0][1]["data"]["client_id"] == "test-client"
    assert calls[0][1]["data"]["client_secret"] == "test-secret"
    assert calls[0][1]["data"]["redirect_uri"].endswith("/api/auth/google/callback")
    for key, bad in (("nonce", "wrong"), ("email_verified", False), ("sub", "")):
        good = claims[key]
        claims[key] = bad
        with pytest.raises(HTTPException):
            accounts.google_identity(data)
        claims[key] = good


def test_google_start_trims_dashboard_pasted_credentials(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "123456-test.apps.googleusercontent.com\n")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", " test-secret\n")
    client = TestClient(app)
    assert client.get("/auth/options").json()["google"]
    response = client.post("/auth/google/start", json={"state": "c"*43, "challenge": "d"*43, "nonce": "b"*43})
    assert response.status_code == 200
    params = parse_qs(urlsplit(response.json()["url"]).query)
    assert params["client_id"] == ["123456-test.apps.googleusercontent.com"]
    assert "client_secret" not in params
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "  \n")
    assert client.get("/auth/options").json()["google"] is False
