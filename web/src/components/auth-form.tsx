"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { Notice } from "@/components/workspace";
export default function AuthForm({ signup = false }: { signup?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("auth/" + (signup ? "signup" : "login"), "POST", {
        email,
        password,
        ...(signup ? { name } : {}),
      });
      router.replace("/dashboard");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <div className="auth-brand-panel">
        <Link href="/" className="ws-brand">
          <span className="brand-mark">O</span>
          <strong>outrivo.</strong>
        </Link>
        <div>
          <span className="auth-pill">YOUR SALES WORKSPACE</span>
          <h1>Better conversations start here.</h1>
          <p>
            Find and organize prospects, prepare personal outreach, and keep
            your AI assistant in sync with your business.
          </p>
          <div className="auth-feature">
            ✦ AI-assisted discovery and drafting
          </div>
          <div className="auth-feature">◎ One organized sales pipeline</div>
          <div className="auth-feature">↗ You stay in control of sending</div>
        </div>
        <small>Outrivo · A smarter way to build relationships</small>
      </div>
      <main className="auth-form-panel">
        <Link href="/" className="ws-muted">
          ← Back to home
        </Link>
        <form onSubmit={submit} className="auth-form">
          <h1>{signup ? "Create your account" : "Welcome back"}</h1>
          <p>
            {signup
              ? "Start your own private workspace."
              : "Sign in to your Outrivo workspace."}
          </p>
          {error && <Notice error>{error}</Notice>}
          {signup && (
            <label>
              Full name
              <input
                autoComplete="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              minLength={signup ? 12 : 1}
              maxLength={128}
              autoComplete={signup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                signup ? "At least 12 characters" : "Enter your password"
              }
            />
          </label>
          {signup && (
            <small>
              Use a unique password. Email verification and automated password
              recovery are not configured yet; use an address you control.
            </small>
          )}
          <button className="ws-button ws-primary" disabled={busy}>
            {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
          </button>
          <p>
            {signup ? "Already have an account?" : "New to Outrivo?"}{" "}
            <Link className="ws-link" href={signup ? "/login" : "/signup"}>
              {signup ? "Sign in" : "Create an account"}
            </Link>
          </p>
        </form>
      </main>
    </div>
  );
}
