"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {Workspace,PageHeading,Notice,Loading,Empty,useAccount} from "@/components/workspace";
import {SupportPanel} from "@/components/support-panel";
import {api,date} from "@/lib/api";
type Metrics={requests:number;failures:number;avg_ms:number;latest?:string};
type Control={stats:Record<string,number>;metrics:Metrics;hourly:(Metrics&{hour:string})[];errors:{id:number;created_at:string;source:string;route:string;code:string;status:number|null;request_id:string|null}[];routes:(Metrics&{route:string})[];models:{provider:string;model:string;status:string;calls:number}[]};
const num=(n:unknown)=>Number(n||0).toLocaleString();
const label=(s:string)=>s.replaceAll("_"," ");
function Platform(){
 const account=useAccount(),[tab,setTab]=useState("overview"),[data,setData]=useState<Control|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[updated,setUpdated]=useState("");
 async function refresh(){setBusy(true);setError("");try{setData(await api<Control>("admin/control"));setUpdated(new Date().toLocaleTimeString());}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 useEffect(()=>{if(account.is_admin){queueMicrotask(refresh);const id=setInterval(refresh,60000);return ()=>clearInterval(id);}},[account.is_admin]);
 if(!account.is_admin)return <><PageHeading title="Platform admin"/><Notice error>Platform owner access required.</Notice><Link href="/dashboard" className="ws-button">Return to your workspace</Link></>;
 const peak=Math.max(1,...(data?.hourly||[]).map(h=>Number(h.requests)));
 return <>
 <PageHeading title="Platform admin" subtitle="Product adoption, reliability and customer support across Outrivo." action={<button onClick={refresh} disabled={busy} className="ws-button">{busy?"Refreshing…":"Refresh data"}</button>}/>
 <div className="p4-tabs" role="group" aria-label="Admin sections">{[["overview","Overview"],["monitoring","Monitoring"],["support","Support inbox"]].map(([id,name])=><button key={id} className={tab===id?"active":""} aria-pressed={tab===id} onClick={()=>setTab(id)}>{name}</button>)}</div>
 {error&&<Notice error>{error}</Notice>}
 {tab==="support"?<SupportPanel admin/>:!data?<Loading/>:<>
 {updated&&<small className="ws-muted">Last refreshed {updated} · auto-refreshes every minute</small>}
 {tab==="overview"?<>
 <div className="ws-stat-grid">{[["Accounts","accounts"],["Verified accounts","verified"],["New accounts · 7d","new_accounts"],["Team workspaces","teams"],["Saved leads","leads"],["Active campaigns","active_campaigns"],["Confirmed sends","confirmed_sends"],["Unresolved support","open_tickets"]].map(([title,key])=><div className="ws-card ws-stat" key={key}><small>{title}</small><strong>{num(data.stats[key])}</strong></div>)}</div>
 <section className="ws-card"><h2>AI activity · past 7 days</h2><div className="ws-stat-grid"><div className="ws-stat"><small>Recorded AI turns</small><strong>{num(data.stats.ai_turns)}</strong></div><div className="ws-stat"><small>Tokens</small><strong>{num(data.stats.tokens)}</strong></div><div className="ws-stat"><small>Estimated provider cost</small><strong>${Number(data.stats.estimated_cost||0).toFixed(4)}</strong></div></div><h3>Model attempts</h3>{data.models.length?<div className="ws-table-wrap"><table className="ws-table"><thead><tr><th>Provider</th><th>Model</th><th>Result</th><th>Calls</th></tr></thead><tbody>{data.models.map(m=><tr key={[m.provider,m.model,m.status].join("-")}><td>{m.provider}</td><td>{m.model}</td><td>{m.status}</td><td>{num(m.calls)}</td></tr>)}</tbody></table></div>:<Empty title="No AI activity" description="Recorded model attempts appear here."/>}</section>
 <div className="ws-two"><section className="ws-card"><h2>Operational health</h2><p className="ws-muted">{data.metrics.requests?num(data.metrics.failures)+" observed failures in "+num(data.metrics.requests)+" requests.":"No recorded requests yet."}</p><button className="ws-button" onClick={()=>setTab("monitoring")}>View monitoring →</button></section><section className="ws-card"><h2>Customer support</h2><p className="ws-muted">{num(data.stats.open_tickets)} unresolved tickets.</p><button className="ws-button" onClick={()=>setTab("support")}>Open inbox →</button></section></div>
 </>:<>
 <div className="ws-stat-grid">{[["Recorded requests",num(data.metrics.requests)],["Recorded failures",num(data.metrics.failures)],["Failure rate",data.metrics.requests?(100*data.metrics.failures/data.metrics.requests).toFixed(2)+"%":"—"],["Mean API latency",data.metrics.requests?num(data.metrics.avg_ms)+" ms":"—"]].map(([title,value])=><div className="ws-card ws-stat" key={title}><small>{title}</small><strong>{value}</strong></div>)}</div>
 <section className="ws-card"><div className="ws-card-heading"><div><h2>Requests · last 24 hourly buckets</h2><p className="ws-muted">UTC · crimson indicates failed requests</p></div><span className="p4-status">{data.metrics.latest?"Telemetry recorded":"Awaiting traffic"}</span></div><div className="p4-chart" role="img" aria-label="Hourly API request counts and failures">{data.hourly.map(h=><div className="p4-chart-column" key={h.hour} title={date(h.hour)+": "+num(h.requests)+" requests, "+num(h.failures)+" failures"}><span style={{height:Math.max(2,100*Number(h.requests)/peak)+"%"}}><i style={{height:Number(h.requests)?100*Number(h.failures)/Number(h.requests)+"%":"0%"}}/></span></div>)}</div><div className="p4-chart-labels"><span>24 hours ago</span><span>Current hour</span></div><p className="ws-muted">Best-effort app telemetry, retained for up to 30 days. Does not measure external uptime or hosting outages. Check Render and Vercel logs for full diagnostics.</p></section>
 <section className="ws-card"><h2>Endpoints</h2>{data.routes.length?<div className="ws-table-wrap"><table className="ws-table"><thead><tr><th>Route</th><th>Requests</th><th>Failures</th><th>Mean latency</th></tr></thead><tbody>{data.routes.map(r=><tr key={r.route}><td>{r.route}</td><td>{num(r.requests)}</td><td>{num(r.failures)}</td><td>{num(r.avg_ms)} ms</td></tr>)}</tbody></table></div>:<p className="ws-muted">No endpoint telemetry yet.</p>}</section>
 <section className="ws-card"><h2>Recent error reports</h2><p className="ws-muted">Sanitized references only. Use the request ID to investigate in host logs.</p>{data.errors.length?<div className="ws-table-wrap"><table className="ws-table"><thead><tr><th>Time</th><th>Source</th><th>Route</th><th>Result</th><th>Reference</th></tr></thead><tbody>{data.errors.map(e=><tr key={e.id}><td>{date(e.created_at)}</td><td>{e.source}</td><td>{e.route}</td><td>{e.status||""} {label(e.code)}</td><td>{e.request_id||"—"}</td></tr>)}</tbody></table></div>:<Empty title="No recorded errors" description="New server failures and reported browser errors appear here."/>}</section>
 </>}
 </>}
 </>;
}
export default function Page(){return <Workspace><Platform/></Workspace>;}
