"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  useAccount,
} from "@/components/workspace";
import { api, startGoogle, type AuthOptions } from "@/lib/api";
const labels: Record<string, string> = {
  name: "Preferred name",
  business: "Business",
  offer: "Offer",
  target_market: "Target market",
  location: "Location",
  tone: "Writing tone",
  preferences: "Preferences",
  goals: "Business goals",
};
function Settings() {
  const user = useAccount();
  const [facts, setFacts] = useState<Record<string, string> | null>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [old, setOld] = useState("");
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [next, setNext] = useState("");
  useEffect(() => {
    api<AuthOptions>("auth/options").then(setOptions).catch(() => {});
    const code = new URLSearchParams(window.location.search).get("google");
    if (code) queueMicrotask(() => {
      if (code === "linked") setInfo("Google is now connected to your account.");
      else setError(code === "conflict" ? "Choose the Google account with your matching Outrivo email, and make sure it is not already connected elsewhere." : "Google linking was not completed. Please try again.");
      history.replaceState(null, "", "/settings");
    });
    api<{ facts: Record<string, string>; allowed_keys: string[] }>("memory")
      .then((d) => {
        setFacts(d.facts);
        setKeys(d.allowed_keys);
      })
      .catch((e) => setError(e.message));
  }, []);
  async function verify() {
    setBusy(true); setError(""); setInfo("");
    try {
      const data = await api<{ already_verified?: boolean }>("auth/verification/request", "POST", {});
      setInfo(data.already_verified ? "Your email is already verified. Refresh to see the status." : "Verification email sent. Open the link while signed into this account.");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function connectGoogle() {
    setBusy(true); setError("");
    try { await startGoogle("link"); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  async function save(key: string) {
    setBusy(true);
    setError("");
    try {
      const value = facts?.[key]?.trim();
      if (value) await api("memory/" + key, "PUT", { value });
      else await api("memory/" + key, "DELETE", {});
      setInfo((labels[key] || key) + " saved.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function password(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("auth/password", "POST", {
        current_password: old,
        new_password: next,
      });
      setOld("");
      setNext("");
      setInfo("Password changed. Other sessions were signed out.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Settings"
        subtitle="Manage your account and what the assistant remembers about your business."
      />
      <section className="ws-card">
        <h2>Account</h2>
        <p>
          <strong>{user.name}</strong> · {user.email}
        </p>
        <div className="account-setting"><div><strong>Email verification</strong><p className="ws-muted">{user.email_verified ? "Verified email address" : "Verify your address to enable password recovery."}</p></div>{user.email_verified ? <span className="account-status verified">Verified</span> : <button className="ws-button" disabled={busy || !options?.email} onClick={verify}>Send verification email</button>}</div>
        {options?.email === false && <small className="ws-muted">Email delivery is not enabled yet.</small>}
        <div className="account-setting"><div><strong>Google sign-in</strong><p className="ws-muted">{user.google_linked ? "Google is connected to this account." : "Connect your matching Google account for easy sign-in."}</p></div>{user.google_linked ? <span className="account-status verified">Connected</span> : <button className="ws-button" disabled={busy || !options?.google} onClick={connectGoogle}>Connect Google</button>}</div>
        {options?.google === false && <small className="ws-muted">Google sign-in is not enabled yet.</small>}
        <p className="ws-muted">
          Account ID: <code>{user.id}</code>
        </p>
      </section>
      {info && <Notice>{info}</Notice>}
      {error && <Notice error>{error}</Notice>}
      <section className="ws-card">
        <div className="ws-card-heading"><h2>Business memory</h2><Link className="ws-button" href="/onboarding">Business setup</Link></div>
        <p className="ws-muted">
          These details help Outrivo personalize conversations across chats. You
          can edit or clear them.
        </p>
        {facts ? (
          keys.map((key) => (
            <div className="ws-memory-row" key={key}>
              <label>
                {labels[key] || key}
                <input
                  value={facts[key] || ""}
                  maxLength={200}
                  onChange={(e) =>
                    setFacts((f) => ({ ...f, [key]: e.target.value }))
                  }
                />
              </label>
              <button
                className="ws-button"
                onClick={() => save(key)}
                disabled={busy}
              >
                Save
              </button>
            </div>
          ))
        ) : (
          <Loading />
        )}
      </section>
      {user.has_password !== false ? <section className="ws-card">
        <h2>Change password</h2>
        <form className="ws-form" onSubmit={password}>
          <label>
            Current password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={old}
              onChange={(e) => setOld(e.target.value)}
            />
          </label>
          <label>
            New password
            <input
              type="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
          <button className="ws-button ws-primary" disabled={busy}>
            Update password
          </button>
        </form>
      </section> : <section className="ws-card"><h2>Password</h2><p className="ws-muted">This account uses Google sign-in. You do not have an Outrivo password.</p></section>}
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <Settings />
    </Workspace>
  );
}
