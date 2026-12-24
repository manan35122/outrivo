"use client";
import Link from "next/link";
import JumpMenu from "./jump-menu";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, selectedTeam, chooseTeam, isSharedPage, type TeamSummary, type User } from "@/lib/api";

const Account = createContext<User | null>(null);
const ActiveTeam = createContext<TeamSummary | null>(null);
export function useActiveTeam(){ return useContext(ActiveTeam); }
export function useAccount() {
  const user = useContext(Account);
  if (!user) throw new Error("Account required");
  return user;
}

const primary = [
  ["/dashboard", "Overview", "overview"],
  ["/today", "Today", "calendar"],
  ["/leads", "Leads", "users"],
  ["/campaigns", "Campaigns", "campaign"],
  ["/outreach", "Outreach", "mail"],
  ["/assistant", "AI Assistant", "spark"],
  ["/history", "History", "history"],
] as const;
const account = [
  ["/settings", "Settings", "settings"],
  ["/teams", "Teams", "users"],
  ["/admin", "Usage", "chart"],
  ["/support", "Help & feedback", "help"],
] as const;
const owner = ["/owner", "Platform admin", "shield"] as const;
const paths: Record<string, string> = {
  overview: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  calendar: "M7 3v4m10-4v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M8 14l3 3 5-5",
  users: "M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M14 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M17 15a4 4 0 0 1 4 4v2 M17 7a3 3 0 0 1 0 6",
  campaign: "M3 11v5l11 2V5L3 9v2m11-3 5-2v11l-5-2M7 17l2 5",
  mail: "M3 5h18v14H3z M3 6l9 7 9-7",
  spark: "M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5L12 2Z",
  history: "M3 12a9 9 0 1 0 3-7M3 4v7h7 M12 7v5l4 2",
  settings: "M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1M18.4 5.6l-2.1 2.1m-8.6 8.6-2.1 2.1 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
  chart: "M3 3v18h18M7 16v-5m5 5V7m5 9v-8",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01",
  shield: "M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z M9 12l2 2 4-4",
  chevron: "m8 10 4 4 4-4",
  check: "m5 12 4 4L19 6",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "m6 6 12 12M18 6 6 18",
  logout: "M10 4H4v16h6m4-13 5 5-5 5m5-5H9",
};
export function WorkIcon({name}: {name:string}) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name] || paths.overview}/></svg>;
}

export function Workspace({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState("");
  const [teamList, setTeamList] = useState<TeamSummary[]>([]);
  const [activeId, setActiveId] = useState("");
  const [teamError, setTeamError] = useState("");
  const [teamsReady, setTeamsReady] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState<"workspace"|"account"|null>(null);
  const workspaceMenu = useRef<HTMLDivElement>(null);
  const accountMenu = useRef<HTMLDivElement>(null);
  const accountId=useRef<string|null>(null);
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    let active = true;
    const loadAccount = () => api<{user:User}>("auth/me").then(d=>{
      if(!active)return;
      if(accountId.current&&accountId.current!==d.user.id){
        // Another tab changed the authenticated account; discard all existing page state.
        setUser(null);chooseTeam("");window.location.reload();return;
      }
      accountId.current=d.user.id;
      setUser(d.user);setError("");
    }).catch(e=>{
      if(!active)return;
      if(e instanceof ApiError && e.status===401){setUser(null);router.replace("/login");}
      else setError(e.message);
    });
    const loadTeams = () => api<{teams:TeamSummary[]}>("teams").then(d=>{
      if(active){setTeamList(d.teams);setTeamError("");setTeamsReady(true);setActiveId(selectedTeam());}
    }).catch(e=>{if(active){setTeamError(e.message);setTeamsReady(true);}});
    // The layout remains mounted between routes. Requests are independent.
    queueMicrotask(()=>{if(active){setActiveId(selectedTeam());void loadAccount();void loadTeams();}});
    const syncScope=()=>{if(active)setActiveId(selectedTeam());};
    // Recheck if the browser returns to this tab, not on every route transition.
    let lastFocus=Date.now();
    const onFocus=()=>{
      if(!active||Date.now()-lastFocus<15000)return;
      lastFocus=Date.now();void loadAccount();void loadTeams();
    };
    window.addEventListener("focus",onFocus);
    window.addEventListener("outrivo:account-changed",loadAccount);
    window.addEventListener("outrivo:teams-changed",loadTeams);
    window.addEventListener("outrivo:scope-changed",syncScope);
    return ()=>{active=false;window.removeEventListener("focus",onFocus);window.removeEventListener("outrivo:account-changed",loadAccount);window.removeEventListener("outrivo:teams-changed",loadTeams);window.removeEventListener("outrivo:scope-changed",syncScope);};
  }, [router]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      const target=e.target as Node;
      if(!workspaceMenu.current?.contains(target)&&!accountMenu.current?.contains(target))setMenu(null);
    }
    function escape(e: KeyboardEvent) {
      if(e.key!=="Escape")return;
      if(menu){
        (menu==="workspace"?workspaceMenu:accountMenu).current?.querySelector("button")?.focus();
        setMenu(null);
      }else setDrawer(false);
    }
    document.addEventListener("pointerdown",outside);
    document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};
  },[menu]);
  async function logout() {
    try {
      await api("auth/logout", "POST", {});
      setUser(null);
      chooseTeam("");
      router.replace("/login");
    } catch (e) {setError((e as Error).message);}
  }
  const activeTeam=teamList.find(t=>t.id===activeId)||null;
  const shared=isSharedPage(path);
  const links=[...primary,...account,...(user?.is_admin?[owner]:[])];
  const closeMenus=()=>{setMenu(null);setDrawer(false);};
  function switchTeam(id:string){
    if(id===activeId){closeMenus();return;}
    chooseTeam(id);
    // Scope changes intentionally remount every page to prevent cross-team data reuse.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/dashboard");
  }
  const navLink=([href,label,icon]:readonly [string,string,string])=>{
    const current=path===href||path.startsWith(href+"/");
    return <Link key={href} href={href} onClick={closeMenus} className={current?"active":""} aria-current={current?"page":undefined}><WorkIcon name={icon}/><span>{label}</span></Link>;
  };
  return (
    <div className="ws-layout">
      <a className="skip-link" href="#workspace-content">Skip to content</a>
      {drawer&&<button className="ws-drawer-overlay" aria-label="Close navigation" onClick={closeMenus}/>}
      <aside className={"ws-sidebar"+(drawer?" ws-sidebar-open":"")} aria-label="Workspace sidebar">
        <div className="ws-brand-row">
          <Link className="ws-brand" href="/dashboard" onClick={closeMenus} aria-label="Outrivo dashboard"><span className="brand-mark" aria-hidden="true"/><strong>outrivo<span>.</span></strong></Link>
          <button className="ws-mobile-close" onClick={closeMenus} aria-label="Close navigation"><WorkIcon name="close"/></button>
        </div>
        <div className="ws-picker" ref={workspaceMenu}>
          <button className="ws-picker-trigger" aria-expanded={menu==="workspace"} aria-controls="ws-workspace-list" disabled={!user || !teamsReady} onClick={()=>setMenu(menu==="workspace"?null:"workspace")}>
            <span className="ws-picker-avatar">{activeTeam?activeTeam.name.slice(0,1).toUpperCase():<WorkIcon name="overview"/>}</span>
            <span className="ws-picker-copy"><small>Workspace</small><strong>{activeTeam?.name||(activeId?(teamsReady?"Unavailable":"Loading…"):"Personal")}</strong></span>
            <WorkIcon name="chevron"/>
          </button>
          {menu==="workspace"&&<div className="ws-popover" id="ws-workspace-list">
            <small>Switch workspace</small>
            <button onClick={()=>switchTeam("")}><span>Personal</span>{!activeId&&<WorkIcon name="check"/>}</button>
            {teamList.map(t=><button key={t.id} onClick={()=>switchTeam(t.id)}><span>{t.name}<small>{t.role}</small></span>{activeId===t.id&&<WorkIcon name="check"/>}</button>)}
            {teamError&&<p className="ws-popover-error">{teamError}</p>}
            <Link href="/teams" onClick={closeMenus}>Manage teams <span>↗</span></Link>
          </div>}
        </div>
        <nav className="ws-nav" aria-label="Workspace navigation">
          <span className="ws-nav-caption">Workspace</span>
          {primary.slice(0,2).map(navLink)}
          <span className="ws-nav-caption">Sales</span>
          {primary.slice(2,5).map(navLink)}
          <span className="ws-nav-caption">Intelligence</span>
          {primary.slice(5).map(navLink)}
        </nav>
        <div className="ws-account-menu" ref={accountMenu}>
          {menu==="account"&&<div className="ws-popover ws-account-popover" id="ws-account-list">
            <small>Account</small>
            {account.map(navLink)}
            {user?.is_admin&&navLink(owner)}
            <button onClick={logout}><WorkIcon name="logout"/><span>Sign out</span></button>
          </div>}
          <button className="ws-account-trigger" aria-expanded={menu==="account"} aria-controls="ws-account-list" onClick={()=>setMenu(menu==="account"?null:"account")} disabled={!user}>
            <span className="ws-avatar">{user?.name.slice(0,1).toUpperCase()||"…"}</span>
            <span className="ws-picker-copy"><strong>{user?.name||"Account"}</strong><small>{user?.email||"Signing in…"}</small></span><WorkIcon name="chevron"/>
          </button>
        </div>
      </aside>
      <main className="ws-main">
        <header className="ws-top">
          <div className="ws-breadcrumb"><button className="ws-mobile-menu" aria-label="Open navigation" aria-expanded={drawer} onClick={()=>setDrawer(!drawer)}><WorkIcon name="menu"/></button><span className="ws-crumb-root">Workspace <span className="ws-muted">/</span></span><strong>{links.find(n=>n[0]===path||path.startsWith(n[0]+"/"))?.[1]||"Account setup"}</strong></div>
          {user&&<JumpMenu links={links}/>}
          <span className="ws-context-label">{shared&&activeTeam?activeTeam.name:"Personal"}</span>
          <Link href={shared&&activeTeam?"/today":"/assistant"} className="ws-button ws-top-action"><WorkIcon name={shared&&activeTeam?"calendar":"spark"}/>{shared&&activeTeam?"Today’s tasks":"Ask Outrivo"}</Link>
        </header>
        <div className="ws-content" id="workspace-content">
          {error&&<Notice error>{error} <button className="ws-button ws-small" onClick={()=>location.reload()}>Retry</button></Notice>}
          {!user|| (shared&&activeId&&!teamsReady) ? (!error&&<Loading/>):
            activeId&&!activeTeam&&shared ? <Notice error>{teamError||"This workspace is unavailable or your membership has ended."} <button className="ws-button ws-small" onClick={()=>switchTeam("")}>Switch to Personal</button></Notice>:
            <Account.Provider value={user}><ActiveTeam.Provider value={shared?activeTeam:null}>{children}</ActiveTeam.Provider></Account.Provider>}
        </div>
      </main>
    </div>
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
  return <div className="ws-skeleton" role="status" aria-label="Loading page"><div className="ws-skeleton-line"/><div className="ws-skeleton-grid"><i/><i/><i/></div><div className="ws-skeleton-panel"><i/><i/><i/></div></div>;
}
