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
import { api, ApiError, selectedTeam, chooseTeam, isSharedPage, type TeamSummary, type User } from "@/lib/api";

const Account = createContext<User | null>(null);
const ActiveTeam = createContext<TeamSummary | null>(null);
export function useActiveTeam(){ return useContext(ActiveTeam); }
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
  ["/teams", "Teams", "⌘"],
  ["/support", "Help & feedback", "?"],
];
export function Workspace({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [teamList, setTeamList] = useState<TeamSummary[]>([]);
  const [activeId, setActiveId] = useState("");
  const [teamError, setTeamError] = useState("");
  const [teamsReady,setTeamsReady]=useState(false);
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    let active = true;
    api<{ user: User }>("auth/me")
      .then((d) => {
        if (!active) return;
        setUser(d.user);
        const saved=selectedTeam();
        setActiveId(saved);
        api<{teams:TeamSummary[]}>("teams").then(t=>{
          if(active){setTeamList(t.teams);setTeamsReady(true);}
        }).catch(e=>{if(active){setTeamError(e.message);setTeamsReady(true);}});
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
      chooseTeam("");
      router.replace("/login");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!user || !teamsReady)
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
  const activeTeam=teamList.find(t=>t.id===activeId)||null;
  const shared=isSharedPage(path);
  const links=user.is_admin?[...nav,["/owner","Platform admin","▣"]]:nav;
  function switchTeam(id:string){chooseTeam(id);
    // Reload the complete workspace when changing the active data scope.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/dashboard");}
  return (
    <Account.Provider value={user}>
      <ActiveTeam.Provider value={shared?activeTeam:null}>
      <div className="ws-layout">
        <aside className="ws-sidebar">
          <Link className="ws-brand" href="/dashboard" aria-label="Outrivo dashboard">
            <span className="brand-mark" aria-hidden="true" />
            <strong>
              outrivo<span>.</span>
            </strong>
          </Link>
          <div className="ws-team-switch"><label htmlFor="workspace-choice">Workspace</label><select id="workspace-choice" value={activeId} onChange={e=>switchTeam(e.target.value)}><option value="">Personal</option>{activeId&&!activeTeam&&<option value={activeId}>Unavailable workspace</option>}{teamList.map(t=><option value={t.id} key={t.id}>{t.name}</option>)}</select><Link href="/teams">Manage teams →</Link></div>
          <nav className="ws-nav" aria-label="Workspace navigation">
            {links.map(([href, label, icon]) => (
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
              {links.find((n) => n[0] === path || path.startsWith(n[0]+"/"))?.[1] || "Outrivo"}
            </span>
            <span className="ws-context-label">{shared&&activeTeam?activeTeam.name: "Personal account"}</span>
            <Link href={shared&&activeTeam?"/today":"/assistant"} className="ws-button ws-primary ws-small">
              {shared&&activeTeam?"Today’s tasks":"✦ Ask Outrivo"}
            </Link>
          </header>
          <div className="ws-content">
            {error && <Notice error>{error}</Notice>}
            {activeId&&!activeTeam&&shared?<Notice error>{teamError||"This workspace is unavailable or your membership has ended."} <button className="ws-button ws-small" onClick={()=>switchTeam("")}>Switch to Personal</button></Notice>:children}
          </div>
        </main>
      </div>
      </ActiveTeam.Provider>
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
