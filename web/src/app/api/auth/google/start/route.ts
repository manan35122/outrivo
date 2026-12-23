import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { backend, origin, oauthCookie, cookieOptions, sha } from "@/lib/google-server";
export const maxDuration = 60;
export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== origin || request.headers.get("x-outrivo-request") !== "1") {
    return NextResponse.json({ detail: "Invalid request origin." }, { status: 403 });
  }
  try {
    const { mode } = await request.json();
    if (mode !== "login" && mode !== "link") return NextResponse.json({ detail: "Invalid Google sign-in request." }, { status: 400 });
    const session = request.cookies.get("outrivo_session")?.value;
    if (mode === "link" && !session) return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const nonce = randomBytes(32).toString("base64url");
    const res = await fetch(backend + "/auth/google/start", {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(50000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state, nonce, challenge: sha(verifier) }),
    });
    const data = await res.json();
    if (!res.ok) return NextResponse.json({ detail: data.detail || "Google sign-in is unavailable." }, { status: res.status });
    const target = new URL(data.url);
    if (target.origin !== "https://accounts.google.com") throw new Error("Invalid Google OAuth URL");
    const response = NextResponse.json({ url: target.href }, { headers: { "Cache-Control": "no-store" } });
    response.cookies.set(oauthCookie, JSON.stringify({ state, verifier, nonce, mode, session: mode === "link" && session ? sha(session) : null }), { ...cookieOptions, maxAge: 600 });
    return response;
  } catch {
    return NextResponse.json({ detail: "Google sign-in is temporarily unavailable." }, { status: 503 });
  }
}
