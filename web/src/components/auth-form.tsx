"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, startGoogle, type AuthOptions, type User } from "@/lib/api";
import { Notice } from "@/components/workspace";
import AuthShell from "@/components/auth-shell";

export default function AuthForm({ signup = false }: { signup?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [options, setOptions] = useState<AuthOptions | null>(null);
  useEffect(() => {
    let active = true;
    const code = new URLSearchParams(window.location.search).get("google");
    if (code) {
      const messages: Record<string, string> = { conflict: "An account already exists. Sign in with your password, then connect Google in Settings.", cancelled: "Google sign-in was cancelled or expired. Try again.", failed: "Google sign-in could not be completed. Try again.", session: "Please sign in and try again." };
      if (messages[code]) queueMicrotask(() => { if (active) setError(messages[code]); });
    }
    api<AuthOptions>("auth/options").then((d) => { if (active) setOptions(d); }).catch(() => {});
    api<{ user: User }>("auth/me").then(() => {
      if (active) router.replace("/dashboard");
    }).catch((e) => {
      if (!active) return;
      if (!(e instanceof ApiError && e.status === 401)) setError("Could not check your current session. You can retry or sign in.");
      setChecking(false);
    });
    return () => { active = false; };
  }, [router]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("auth/" + (signup ? "signup" : "login"), "POST", { email, password, ...(signup ? { name } : {}) });
      router.replace(signup ? "/onboarding" : "/dashboard");
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  async function google() {
    setBusy(true); setError("");
    try { await startGoogle(); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return <AuthShell>
    {checking ? <div className="auth-form" role="status"><h1>Checking your session…</h1><p>Opening Outrivo if you are already signed in.</p></div> : <form onSubmit={submit} className="auth-form">
      <h1>{signup ? "Create your account" : "Welcome back"}</h1>
      <p>{signup ? "Start your own private workspace." : "Sign in to your Outrivo workspace."}</p>
      {error && <Notice error>{error}</Notice>}
      <button type="button" className="ws-button auth-google" disabled={busy || !options?.google} onClick={google}><span className="google-letter" aria-hidden="true">G</span> Continue with Google</button>
      {options?.google === false && <small>Google sign-in is not enabled yet.</small>}
      <div className="auth-or"><span>or use email</span></div>
      {signup && <label>Full name<input autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" /></label>}
      <label>Email address<input type="email" required maxLength={254} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
      <label>Password<div className="auth-password-field"><input required type={showPassword ? "text" : "password"} minLength={signup ? 12 : 1} maxLength={128} autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={signup ? "At least 12 characters" : "Enter your password"} /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Hide" : "Show"}</button></div></label>
      {!signup && <Link className="ws-link auth-forgot" href="/forgot-password">Forgot password?</Link>}
      {signup && <small>Use a unique password and an email address you control. {options?.email === false ? "Email delivery is not configured yet." : "Verify your email in your workspace to enable password recovery."}</small>}
      <button className="ws-button ws-primary" disabled={busy}>{busy ? "Please wait…" : signup ? "Create account" : "Sign in"}</button>
      <p>{signup ? "Already have an account?" : "New to Outrivo?"}{" "}<Link className="ws-link" href={signup ? "/login" : "/signup"}>{signup ? "Sign in" : "Create an account"}</Link></p>
    </form>}
  </AuthShell>;
}
