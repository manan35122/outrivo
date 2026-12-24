import { NextRequest, NextResponse } from "next/server";

const backend = (
  process.env.AGENT_API_URL ||
  process.env.NEXT_PUBLIC_AGENT_API_URL ||
  "https://outrivo.onrender.com"
).replace(/\/$/, "");
const COOKIE = "outrivo_session";
export const maxDuration = 60;

function allowed(path: string) {
  return /^(?:auth\/(?:login|signup|me|logout|password|options|verification\/(?:request|complete)|reset\/(?:request|complete)|onboarding)|chat|dashboard|leads(?:\/\d+(?:\/(?:notes|analyze))?|\/(?:import|bulk))?|threads(?:\/[\w-]+)?|outreach(?:\/\d+(?:\/sent)?)?|memory(?:\/[a-z_]+)?|discovery(?:\/options|\/save)?|admin\/(?:overview|control|support(?:\/\d+(?:\/replies)?)?)|teams(?:\/team_[a-f0-9]{32}(?:\/invites(?:\/\d+)?|\/members\/acct_[a-f0-9]{32})?|\/invitations\/\d+\/accept)?|support(?:\/\d+(?:\/replies)?)?|telemetry|campaigns(?:\/\d+(?:\/enroll|\/members\/\d+)?)?|campaign-templates(?:\/\d+)?|campaign-tasks\/\d+(?:\/(?:draft|skip))?|daily-plan)$/.test(
    path,
  );
}

async function forward(
  request: NextRequest,
  ctx: { params: Promise<{ path: string[] }> },
) {
  const path = (await ctx.params).path.join("/");
  if (!allowed(path))
    return NextResponse.json({ detail: "Not found." }, { status: 404 });
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    let originHost = "";
    try {
      if (origin) originHost = new URL(origin).host;
    } catch {}
    if (
      !originHost ||
      originHost !== request.headers.get("host") ||
      request.headers.get("x-outrivo-request") !== "1"
    ) {
      return NextResponse.json(
        { detail: "Invalid request origin." },
        { status: 403 },
      );
    }
  }
  const sessionAuth = path === "auth/login" || path === "auth/signup";
  const publicAuth = sessionAuth || ["auth/options", "auth/reset/request", "auth/reset/complete"].includes(path);
  const token = request.cookies.get(COOKIE)?.value;
  if (!publicAuth && !token)
    return NextResponse.json({ detail: "Please sign in." }, { status: 401 });
  let body: string | undefined;
  if (request.method !== "GET") {
    if (Number(request.headers.get("content-length") || 0) > 500_000) {
      return NextResponse.json(
        { detail: "Request too large." },
        { status: 413 },
      );
    }
    body = await request.text();
    if (body.length > 500_000)
      return NextResponse.json(
        { detail: "Request too large." },
        { status: 413 },
      );
  }
  try {
    const response = await fetch(
      backend + "/" + path + request.nextUrl.search,
      {
        method: request.method,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(55000),
        headers: {
          "Content-Type": "application/json",
          ...(token && !publicAuth ? { Authorization: "Bearer " + token } : {}),
          ...(request.headers.get("x-outrivo-workspace") ? {"X-Outrivo-Workspace":request.headers.get("x-outrivo-workspace")!} : {}),
        },
        ...(body !== undefined ? { body } : {}),
      },
    );
    const data = await response.json();
    const sessionToken = sessionAuth && response.ok ? data.token : undefined;
    if (sessionAuth) delete data.token;
    const result = NextResponse.json(data, {
      status: response.status,
      headers: { "Cache-Control": "no-store", ...(response.headers.get("x-request-id") ? {"X-Request-ID":response.headers.get("x-request-id")!} : {}) },
    });
    if (sessionToken) {
      result.cookies.set(COOKIE, sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 86400,
      });
    }
    if (path === "auth/logout" || (response.status === 401 && !publicAuth)) {
      result.cookies.set(COOKIE, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }
    return result;
  } catch {
    return NextResponse.json(
      {
        detail:
          "The backend is waking up or unavailable. Please retry shortly.",
      },
      { status: 503 },
    );
  }
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const PUT = forward;
export const DELETE = forward;
