"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeading, Notice, Empty, Loading, Stage, useAccount, useActiveTeam, WorkIcon } from "@/components/workspace";
import { api, display, date, STAGES, type Lead } from "@/lib/api";
type Summary = {
  total:number; drafts:number; sent:number; stages:Record<string,number>; recent:Lead[];
};
export default function Dashboard(){
  const user=useAccount();
  const team=useActiveTeam();
  const [data,setData]=useState<Summary|null>(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    api<Summary>("dashboard").then(d=>{if(active)setData(d);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[]);
  const next = !data?.total ? {title:"Build your first lead list.", description:"Find businesses that match your target market or import contacts you already have.", href:"/leads?discover=1", action:"Discover businesses"}
    : data.drafts>0 ? {title:"Turn drafts into conversations.", description:"Review your saved messages and decide who to contact next.", href:"/outreach", action:"Review drafts"}
    : {title:"Make today count.", description:"Review follow-ups, open campaign tasks and keep your pipeline moving.", href:"/today", action:"Plan my day"};
  return <>
    <PageHeading title={team?team.name:"Welcome, "+user.name.split(" ")[0]} subtitle={team?"Shared pipeline":undefined} action={<Link className="ws-button ws-primary" href="/leads?discover=1"><WorkIcon name="users"/> Find leads</Link>}/>
    {((!team&&!user.onboarding_complete)||!user.email_verified)&&<div className="dashboard-setup"><span>{!team&&!user.onboarding_complete?"Finish setting up your workspace.":"Keep your account secure."}</span>{!team&&!user.onboarding_complete&&<Link href="/onboarding" className="ws-link">Complete profile →</Link>}{!user.email_verified&&<Link href="/settings" className="ws-link">Verify email →</Link>}</div>}
    {error?<Notice error>{error}</Notice>:!data?<Loading/>:<>
      <section className="ws-card dashboard-summary" aria-label="Pipeline summary">
        {([["Total leads",data.total,"users"],["Drafts",data.drafts,"mail"],["Marked sent",data.sent,"check"],["Won leads",data.stages.won||0,"campaign"]] as const).map(([label,n,icon])=><div key={label}><WorkIcon name={icon}/><strong>{n.toLocaleString()}</strong><small>{label}</small></div>)}
      </section>
      <div className="dashboard-grid">
        <section className="ws-card">
          <div className="ws-card-heading"><h2>Sales pipeline</h2><Link href="/leads" className="ws-link">View leads →</Link></div>
          {STAGES.map(s=><div className="ws-pipeline-row" key={s}><Stage value={s}/><div className="ws-track"><div style={{width:data.total?((data.stages[s]||0)/data.total)*100+"%":"0%"}}/></div><strong>{data.stages[s]||0}</strong></div>)}
        </section>
        <section className="ws-card dashboard-next">
          <div><small className="text-xs font-semibold">Next step</small><h2 className="mt-4">{next.title}</h2><p>{next.description}</p></div>
          <div className="ws-row-actions"><Link className="ws-button ws-primary" href={next.href}>{next.action} →</Link>{next.href!=="/today"&&<Link className="ws-link" href="/today">Today’s tasks ↗</Link>}</div>
        </section>
      </div>
      <section className="ws-card dashboard-recent">
        <div className="ws-card-heading"><h2>Recently updated leads</h2><Link href="/leads" className="ws-link">All leads →</Link></div>
        {data.recent.length?<div className="ws-table-wrap"><table className="ws-table"><thead><tr><th>Business</th><th>City</th><th>Stage</th><th>Updated</th></tr></thead><tbody>{data.recent.map(l=><tr key={l.id}><td><Link href={"/leads/"+l.id}>{display(l)}</Link></td><td>{l.city||"—"}</td><td><Stage value={l.stage}/></td><td>{l.updated_at?date(l.updated_at):"—"}</td></tr>)}</tbody></table></div>:<Empty title="Your pipeline is ready" description="Add your first businesses to start tracking opportunities." action={<Link href="/leads" className="ws-button">Add or import leads</Link>}/>}
      </section>
    </>}
  </>;
}
