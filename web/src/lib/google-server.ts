import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";

export const backend = (
  process.env.AGENT_API_URL || process.env.NEXT_PUBLIC_AGENT_API_URL || "https://outrivo.onrender.com"
).replace(/\/$/, "");
export const origin = (process.env.PUBLIC_WEB_URL || (process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://outrivo.vercel.app")).replace(/\/$/, "");
export const secure = process.env.NODE_ENV === "production";
export const oauthCookie = secure ? "__Host-outrivo_oauth" : "outrivo_oauth";
export const cookieOptions = { httpOnly: true, secure, sameSite: "lax" as const, path: "/" };
export const sha = (s: string) => createHash("sha256").update(s).digest("base64url");
export function clearFlow(response: NextResponse) {
  response.cookies.set(oauthCookie, "", { ...cookieOptions, maxAge: 0 });
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
