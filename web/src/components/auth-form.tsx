"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { Notice } from "@/components/workspace";
import { DemoPipeline } from "@/components/product-scene";
export default function AuthForm({ signup = false }: { signup?: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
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
          <span className="brand-mark" aria-hidden="true" />
          <strong>outrivo<span>.</span></strong>
        </Link>
        <div>
          <h1>Your pipeline.<br /><span>Your next move.</span></h1>
          <p>Discover businesses, prepare outreach and stay on top of every conversation.</p>
          <div className="auth-preview-card">
            <div className="auth-preview-card-header"><span>Workspace overview</span><small>Sample data</small></div>
            <DemoPipeline compact />
          </div>
        </div>
        <small>Outrivo · AI sales workspace</small>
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
            <div className="auth-password-field">
              <input
                required
                type={showPassword ? "text" : "password"}
                minLength={signup ? 12 : 1}
                maxLength={128}
                autoComplete={signup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={signup ? "At least 12 characters" : "Enter your password"}
              />
              <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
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
