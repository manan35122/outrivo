"use client";
import { useEffect, useState, type FormEvent } from "react";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  useAccount,
} from "@/components/workspace";
import { api } from "@/lib/api";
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
  const [next, setNext] = useState("");
  useEffect(() => {
    api<{ facts: Record<string, string>; allowed_keys: string[] }>("memory")
      .then((d) => {
        setFacts(d.facts);
        setKeys(d.allowed_keys);
      })
      .catch((e) => setError(e.message));
  }, []);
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
        <small className="ws-muted">
          Account email is not verified. Account recovery by email is not yet
          configured.
        </small>
        <p className="ws-muted">
          Account ID: <code>{user.id}</code>
        </p>
      </section>
      {info && <Notice>{info}</Notice>}
      {error && <Notice error>{error}</Notice>}
      <section className="ws-card">
        <h2>Business memory</h2>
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
      <section className="ws-card">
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
      </section>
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
