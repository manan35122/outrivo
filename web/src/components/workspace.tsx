"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, type User } from "@/lib/api";

const Account = createContext<User | null>(null);
export function useAccount() {
  const user = useContext(Account);
  if (!user) throw new Error("Account required");
  return user;
}
const nav = [
  ["/dashboard", "Overview", "▦"],
  ["/today", "Today", "◷"],
  ["/assistant", "AI Assistant", "✦"],
  ["/leads", "Leads", "◎"],
  ["/campaigns", "Campaigns", "▤"],
  ["/outreach", "Outreach", "↗"],
  ["/history", "History", "◷"],
  ["/admin", "Usage", "▥"],
  ["/settings", "Settings", "⚙"],
];
export function Workspace({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    let active = true;
    api<{ user: User }>("auth/me")
      .then((d) => {
        if (active) setUser(d.user);
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof ApiError && e.status === 401) router.replace("/login");
        else setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [router]);
  async function logout() {
    try {
      await api("auth/logout", "POST", {});
      router.replace("/login");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!user)
    return (
      <div className="workspace-loading">
        <div className="brand-mark" aria-hidden="true" />
        <p>{error || "Opening your workspace…"}</p>
        {error && (
          <button className="ws-button" onClick={() => location.reload()}>
            Retry
          </button>
        )}
      </div>
    );
  return (
    <Account.Provider value={user}>
      <div className="ws-layout">
        <aside className="ws-sidebar">
          <Link className="ws-brand" href="/dashboard" aria-label="Outrivo dashboard">
            <span className="brand-mark" aria-hidden="true" />
            <strong>
              outrivo<span>.</span>
            </strong>
          </Link>
          <nav className="ws-nav" aria-label="Workspace navigation">
            {nav.map(([href, label, icon]) => (
              <div className="ws-nav-item" key={href}>
                {(href === "/dashboard" || href === "/admin") && (
                  <span className="ws-nav-caption">{href === "/dashboard" ? "Workspace" : "Account"}</span>
                )}
                <Link
                  className={(path === href || path.startsWith(href + "/")) ? "active" : ""}
                  href={href}
                  aria-current={path === href ? "page" : undefined}
                >
                  <span className="ws-nav-icon" aria-hidden="true">{icon}</span>
                  <span>{label}</span>
                </Link>
              </div>
            ))}
          </nav>
          <div className="ws-account">
            <div className="ws-avatar">
              {user.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="ws-account-details">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
            <button title="Sign out" aria-label="Sign out" onClick={logout}>
              ↪
            </button>
          </div>
        </aside>
        <main className="ws-main">
          <header className="ws-top">
            <span>
              Workspace <span className="ws-muted">/</span>{" "}
              {nav.find((n) => n[0] === path || path.startsWith(n[0]+"/"))?.[1] || "Outrivo"}
            </span>
            <Link href="/assistant" className="ws-button ws-primary ws-small">
              ✦ Ask Outrivo
            </Link>
          </header>
          <div className="ws-content">
            {error && <Notice error>{error}</Notice>}
            {children}
          </div>
        </main>
      </div>
    </Account.Provider>
  );
}
export function PageHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ws-heading">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
export function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <div
      role={error ? "alert" : "status"}
      className={"ws-notice " + (error ? "ws-error" : "")}
    >
      {children}
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="ws-empty">
      <span className="ws-empty-icon" aria-hidden="true">◇</span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Stage({ value }: { value: string }) {
  return <span className={"ws-stage ws-stage-" + value}>{value}</span>;
}
export function Loading() {
  return <div className="ws-loading" role="status">Loading workspace data…</div>;
}
