"use client";
import Link from "next/link";
import {useParams} from "next/navigation";
import {useEffect,useState,Suspense,type FormEvent} from "react";
import {Workspace,PageHeading,Notice,Loading,Stage,Empty,useActiveTeam} from "@/components/workspace";
import {api,display,date,safeUrl,STAGES,type Lead,type Draft} from "@/lib/api";
import {Fit,FollowUp} from "@/components/crm";
type Detail = {lead:Lead;activity:{id:number;kind:string;detail:string;created_at:string}[];outreach:(Draft&{sent_at?:string|null})[]};
const fields=["name","company","industry","city","email","phone","website","notes","stage","follow_up_on"] as const;
type Form=Record<typeof fields[number],string>;
function Profile({id}:{id:string}){
  const team=useActiveTeam();
  const [data,setData]=useState<Detail|null>(null);
  const [form,setForm]=useState<Form|null>(null);
  const [error,setError]=useState("");
  const [info,setInfo]=useState("");
  const [busy,setBusy]=useState(false);
  const [analyzing,setAnalyzing]=useState(false);
  const [note,setNote]=useState("");
  const [editing,setEditing]=useState(false);
  async function refresh(){const d=await api<Detail>("leads/"+id);setData(d);setForm(Object.fromEntries(fields.map(k=>[k,d.lead[k]||""])) as Form);}
  useEffect(()=>{let active=true;api<Detail>("leads/"+id).then(d=>{if(active){setData(d);setForm(Object.fromEntries(fields.map(k=>[k,d.lead[k]||""])) as Form);}}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[id]);
  async function save(e:FormEvent){e.preventDefault();if(!form)return;setBusy(true);setError("");setInfo("");try{
    await api("leads/"+id,"PATCH",Object.fromEntries(fields.map(k=>[k,form[k].trim()||null])));
    await refresh();setEditing(false);setInfo("Lead updated.");
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function addNote(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await api("leads/"+id+"/notes","POST",{text:note});setNote("");await refresh();setInfo("Note added.");}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function analyze(){setAnalyzing(true);setError("");setInfo("");try{await api("leads/"+id+"/analyze","POST",{});await refresh();setInfo("AI assessment updated.");}catch(e){setError((e as Error).message);}finally{setAnalyzing(false);}}
  if(!data||!form)return <><Link href="/leads" className="ws-link">← All leads</Link>{error?<Notice error>{error}</Notice>:<Loading/>}</>;
  const l=data.lead;
  const timeline=[...data.activity,...data.outreach.map(o=>({id:-o.id,kind:"outreach",detail:(o.sent_manually?"Manually sent: ":"Draft saved: ")+(o.subject||o.channel),created_at:o.sent_at||o.created_at})),...(l.created_at?[{id:0,kind:"created",detail:"Lead added",created_at:l.created_at}]:[])].sort((a,b)=>b.created_at.localeCompare(a.created_at));
  return <>
    <Link href="/leads" className="ws-link">← All leads</Link>
    <PageHeading title={display(l)} subtitle={[l.industry,l.city].filter(Boolean).join(" · ")||"Lead profile"} action={<Link className="ws-button ws-primary" href={"/outreach?lead="+id}>Create outreach draft</Link>}/>
    {error&&<Notice error>{error}</Notice>}{info&&<Notice>{info}</Notice>}
    <div className="crm-summary"><div><span>Stage</span><Stage value={l.stage}/></div><div><span>Fit score</span><Fit lead={l}/></div><div><span>Follow-up</span><FollowUp lead={l}/></div><div><span>Source</span><strong>{l.source||"Manual"}</strong></div></div>
    <div className="crm-detail-grid">
      <section className="ws-card">
        <div className="ws-card-heading"><h2>Business & contact</h2><button className="ws-button ws-small" disabled={busy||analyzing} onClick={()=>setEditing(!editing)}>{editing?"Cancel":"Edit details"}</button></div>
        {editing?<form className="ws-form" onSubmit={save}><div className="ws-form-grid">{fields.filter(k=>k!=="notes"&&k!=="stage").map(k=><label key={k}>{k==="follow_up_on"?"Follow-up date":k[0].toUpperCase()+k.slice(1)}<input required={k==="name"} type={k==="follow_up_on"?"date":k==="email"?"email":k==="website"?"url":"text"} value={form[k]} onChange={e=>setForm(f=>f?{...f,[k]:e.target.value}:f)}/></label>)}<label>Stage<select value={form.stage} onChange={e=>setForm(f=>f?{...f,stage:e.target.value}:f)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select></label></div><label>Profile notes<textarea rows={3} maxLength={2000} value={form.notes} onChange={e=>setForm(f=>f?{...f,notes:e.target.value}:f)}/></label><button className="ws-button ws-primary" disabled={busy}>Save changes</button></form>:
        <dl className="crm-details">{([["Contact name",l.name],["Company",l.company],["Industry",l.industry],["Location",l.city],["Email",l.email],["Phone",l.phone]] as const).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value||"Not supplied"}</dd></div>)}<div><dt>Website</dt><dd>{safeUrl(l.website)?<a className="ws-link" href={safeUrl(l.website)!} target="_blank" rel="noreferrer">Open website ↗</a>:l.website||"Not supplied"}</dd></div><div><dt>Listing source</dt><dd>{safeUrl(l.source_ref)?<a className="ws-link" href={safeUrl(l.source_ref)!} target="_blank" rel="noreferrer">View original listing ↗</a>:"No linked listing"}</dd></div><div className="crm-wide"><dt>Profile notes</dt><dd className="crm-pre">{l.notes||"No notes yet."}</dd></div></dl>}
      </section>
      <section className="ws-card crm-analysis">
        <div className="ws-card-heading"><h2>Lead intelligence</h2>{!team&&<button className="ws-button ws-primary ws-small" disabled={analyzing||editing||busy} onClick={analyze}>{analyzing?"Analyzing…":l.research?"Refresh analysis":"Analyze with AI"}</button>}</div>
        <p className="ws-muted">Fit estimate based on saved listing details and your business profile, not a prediction of sales. No website crawl or contact verification.</p>
        {l.analysis_stale&&<p className="crm-due today">Details changed. Run analysis again.</p>}
        <div className="crm-score-display"><strong>{l.fit_score??"—"}<small> / 100</small></strong><div className="crm-score-track"><span style={{width:(l.fit_score||0)+"%"}}/></div><span>{l.score_kind==="ai"?"AI assessment":"Rules-based estimate"}</span></div>
        <ul className="crm-reasons">{(l.score_reasons||[]).map((r,i)=><li key={i}>{r}</li>)}</ul>
        {l.research&&<><h3>Company assessment</h3><p className="crm-pre">{l.research.summary}</p><h3>Recommended next step</h3><p className="crm-pre">{l.research.next_step}</p>{l.analyzed_at&&<small className="ws-muted">Analyzed {date(l.analyzed_at)}</small>}</>}
        <div className="crm-source-links">{safeUrl(l.source_ref)&&<a className="ws-link" href={safeUrl(l.source_ref)!} target="_blank" rel="noreferrer">Original listing ↗</a>}{safeUrl(l.website)&&<a className="ws-link" href={safeUrl(l.website)!} target="_blank" rel="noreferrer">Listed website ↗</a>}<Link className="ws-link" href="/settings">Edit target market</Link></div>
      </section>
      <section className="ws-card"><div className="ws-card-heading"><h2>Activity & notes</h2></div>
        <form className="ws-form" onSubmit={addNote}><label>Add a note<textarea placeholder="Record research, call notes or next steps…" value={note} onChange={e=>setNote(e.target.value)} maxLength={2000} rows={3} required/></label><button className="ws-button ws-small" disabled={busy||analyzing||editing||!note.trim()}>Save note</button></form>
        <div className="crm-timeline">{timeline.map(a=><div className="crm-event" key={a.kind+"-"+a.id}><span className="crm-event-dot"/><div><strong>{a.kind==="follow_up"?"Follow-up":a.kind==="stage"?"Stage changed":a.kind==="analysis"?"AI analysis":a.kind==="outreach"?"Outreach":a.kind==="created"?"Created":a.kind==="campaign"?"Campaign":"Note"}</strong><small>{date(a.created_at)}</small><p className="crm-pre">{a.detail}</p></div></div>)}</div>
      </section>
      <section className="ws-card"><div className="ws-card-heading"><h2>Outreach history</h2><Link className="ws-link" href="/outreach">All outreach ↗</Link></div>
        {!data.outreach.length?<Empty title="No outreach yet" description="Create a draft and review it before sending manually."/>:data.outreach.map(o=><article key={o.id} className="crm-outreach-item"><div><strong>{o.subject||o.channel}</strong><span className="crm-status">{o.sent_manually?"Manually sent":o.status}</span></div><small className="ws-muted">{date(o.created_at)} · {o.channel}</small><p className="crm-pre">{o.body}</p></article>)}
      </section>
    </div>
  </>;
}
function RouteProfile(){const {id}=useParams<{id:string}>();return <Profile id={id}/>;}
export default function Page(){return <Suspense fallback={<Loading/>}><Workspace><RouteProfile/></Workspace></Suspense>;}
