"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type AuthOptions } from "@/lib/api";
import { Notice } from "@/components/workspace";
import AuthShell from "@/components/auth-shell";
export default function RecoveryForm({ mode }: { mode: "forgot" | "reset" | "verify" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [needsLogin, setNeedsLogin] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.slice(1)).get("token") || "";
    queueMicrotask(() => { setToken(t); setReady(true); });
    api<AuthOptions>("auth/options").then(d => setAvailable(d.email)).catch(() => {});
  }, []);
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      if (mode === "forgot") {
        const d = await api<{ message: string }>("auth/reset/request", "POST", { email });
        setInfo(d.message);
      } else if (mode === "verify") {
        await api("auth/verification/complete", "POST", { token });
        history.replaceState(null, "", "/verify-email");
        setInfo("Email verified. Your account can now use email recovery if you have a password.");
      } else {
        if (password !== confirm) throw new Error("Passwords do not match.");
        await api("auth/reset/complete", "POST", { token, password });
        history.replaceState(null, "", "/reset-password");
        setInfo("Password updated. Sign in with your new password; previous sessions are invalid.");
      }
    } catch (e) {
      if (mode === "verify" && e instanceof ApiError && e.status === 401) {
        setNeedsLogin(true); setError("Sign in to the account whose email you are verifying, then reopen the original link.");
      } else setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return <AuthShell><form className="auth-form" onSubmit={submit}>
    <h1>{mode === "forgot" ? "Reset your password" : mode === "reset" ? "Choose a new password" : "Verify your email"}</h1>
    <p>{mode === "forgot" ? "Get a one-time reset link for a verified password account." : mode === "reset" ? "Use a unique password with at least 12 characters." : "Confirm your email address while signed into your Outrivo account."}</p>
    {error && <Notice error>{error}</Notice>}
    {info ? <><Notice>{info}</Notice><Link className="ws-button ws-primary" href={mode === "verify" ? "/settings" : "/login"}>{mode === "verify" ? "Back to settings" : "Sign in"}</Link></> :
      <>
        {mode === "forgot" && <><label>Email address<input type="email" required maxLength={254} autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label>{available === false && <Notice error>Email recovery is not enabled yet. Google users can continue with Google.</Notice>}</>}
        {mode === "reset" && <><label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)}/></label><label>Confirm password<input type="password" autoComplete="new-password" minLength={12} maxLength={128} required value={confirm} onChange={e => setConfirm(e.target.value)}/></label></>}
        {mode !== "forgot" && ready && !token && <Notice error>No valid link was supplied. Request a new email.</Notice>}
        <button className="ws-button ws-primary" disabled={busy || (mode === "forgot" ? available !== true : !token)}>{busy ? "Please wait…" : mode === "forgot" ? "Send reset link" : mode === "reset" ? "Update password" : "Verify email"}</button>
        {needsLogin && <Link href="/login" className="ws-link">Sign in to verify</Link>}
        <Link href={mode === "reset" ? "/forgot-password" : "/login"} className="ws-link">{mode === "reset" ? "Request another link" : "Back to sign in"}</Link>
      </>}
    </form></AuthShell>;
}
