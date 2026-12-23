import { NextRequest, NextResponse } from "next/server";
import { backend, origin, oauthCookie, cookieOptions, clearFlow, sha } from "@/lib/google-server";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  let link = false;
  function fail(code: string) {
    const url = new URL(link ? "/settings" : "/login", origin);
    url.searchParams.set("google", code);
    return clearFlow(NextResponse.redirect(url));
  }
  try {
    const flow = JSON.parse(request.cookies.get(oauthCookie)?.value || "{}");
    link = flow.mode === "link";
    const { state, verifier, nonce } = flow;
    const code = request.nextUrl.searchParams.get("code");
    if (!state || !verifier || !nonce || request.nextUrl.searchParams.get("state") !== state || !code) return fail("cancelled");
    const session = request.cookies.get("outrivo_session")?.value;
    if (link && (!session || sha(session) !== flow.session)) return fail("session");
    // The Google authorization code is exchanged server-side, and never rendered.
    const res = await fetch(backend + (link ? "/auth/google/link" : "/auth/google/exchange"), {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(50000),
      headers: { "Content-Type": "application/json", ...(link ? { Authorization: "Bearer " + session } : {}) },
      body: JSON.stringify({ code, verifier, nonce }),
    });
    const data = await res.json();
    if (!res.ok) return fail(res.status === 409 ? "conflict" : "failed");
    const response = clearFlow(NextResponse.redirect(new URL(link ? "/settings?google=linked" : data.user?.onboarding_complete ? "/dashboard" : "/onboarding", origin)));
    if (!link) {
      if (typeof data.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(data.token)) return fail("failed");
      response.cookies.set("outrivo_session", data.token, { ...cookieOptions, maxAge: 7 * 86400 });
    }
    return response;
  } catch {
    return fail("failed");
  }
}
