"use client";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import {useEffect,useState,Suspense,type FormEvent} from "react";
import {Workspace, PageHeading, Notice, Loading, Empty, Stage} from "@/components/workspace";
import {ApiError,api,display,type Lead} from "@/lib/api";
import {type Campaign,type CampaignDetail,type SequenceStep,type Template,type Recipient,todayISO,shortDay,VARIABLES,firstStep,followupStep} from "@/lib/campaigns";

function Status({value}:{value:string}){
  return <span className={"camp-status camp-"+value}>{value.replaceAll("_"," ")}</span>;
}
function Variables(){return <div className="camp-variables"><span>Personalization variables</span>{VARIABLES.map(v=><code key={v}>{"{{"+v+"}}"}</code>)}</div>;}
function StepEditor({steps,onChange,templates}:{steps:SequenceStep[];onChange:(s:SequenceStep[])=>void;templates:Template[]}){
  function patch(i:number,data:Partial<SequenceStep>){onChange(steps.map((s,j)=>j===i?{...s,...data}:s));}
  function move(i:number,by:number){const next=[...steps];[next[i],next[i+by]]=[next[i+by],next[i]];onChange(next);}
  return <div className="camp-sequence">
    <Variables/>
    {steps.map((s,i)=><section className="camp-step" key={i}>
      <div className="camp-step-heading"><span className="camp-step-number">{i+1}</span><div><strong>{i===0?"First email":"Follow-up "+i}</strong><small>{i===0?"After enrollment date":"After previous step is sent or skipped"}</small></div>
        <div className="ws-row-actions">
          <button type="button" className="ws-button ws-small" disabled={i===0} onClick={()=>move(i,-1)} aria-label={"Move step "+(i+1)+" up"}>↑</button>
          <button type="button" className="ws-button ws-small" disabled={i===steps.length-1} onClick={()=>move(i,1)} aria-label={"Move step "+(i+1)+" down"}>↓</button>
          <button type="button" className="ws-button ws-small ws-danger" disabled={steps.length===1} onClick={()=>onChange(steps.filter((_,j)=>j!==i))}>Remove</button>
        </div>
      </div>
      <div className="ws-form-grid">
        <label>Delay (days)<input type="number" min={0} max={90} required value={s.delay_days} onChange={e=>patch(i,{delay_days:Number(e.target.value)})}/></label>
        <label>Use saved template<select value="" onChange={e=>{const t=templates.find(t=>t.id===Number(e.target.value));if(t)patch(i,{subject:t.subject,body:t.body});}}><option value="">Select a template…</option>{templates.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      </div>
      <label>Subject<input required maxLength={150} value={s.subject} onChange={e=>patch(i,{subject:e.target.value})}/></label>
      <label>Message<textarea required rows={5} maxLength={1500} value={s.body} onChange={e=>patch(i,{body:e.target.value})}/></label>
    </section>)}
    <button type="button" className="ws-button" disabled={steps.length>=10} onClick={()=>onChange([...steps,{...followupStep}])}>＋ Add follow-up step</button>
  </div>;
}
function CampaignEditor({current,templates,onSaved,onCancel}:{current?:CampaignDetail;templates:Template[];onSaved:(id:number)=>void;onCancel:()=>void}){
  const [name,setName]=useState(current?.campaign.name||"");
  const [goal,setGoal]=useState(current?.campaign.goal||"");
  const [steps,setSteps]=useState<SequenceStep[]>(current?.steps||[{...firstStep},{...followupStep}]);
  const editable=!current||(current.campaign.status==="draft"&&current.campaign.recipients===0);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  async function save(e:FormEvent){
    e.preventDefault();setBusy(true);setError("");
    try{
      const result=await api<{id?:number}>(current?"campaigns/"+current.campaign.id:"campaigns",current?"PATCH":"POST",
        {name,goal,...(editable?{steps:steps.map(({delay_days,subject,body})=>({delay_days,subject,body}))}:{})});
      onSaved(current?.campaign.id||result.id!);
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  return <section className="ws-card camp-editor">
    <div className="ws-card-heading"><h2>{current?"Edit campaign":"Create a campaign"}</h2><button className="ws-button ws-small" onClick={onCancel}>Cancel</button></div>
    {error&&<Notice error>{error}</Notice>}
    <form className="ws-form" onSubmit={save}>
      <label>Campaign name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Dental clinics — website redesign"/></label>
      <label>Goal <span className="ws-muted">(optional)</span><textarea maxLength={500} rows={2} value={goal} onChange={e=>setGoal(e.target.value)} placeholder="What do you want to achieve?"/></label>
      {editable?<StepEditor steps={steps} onChange={setSteps} templates={templates}/>:<p className="ws-muted">Sequence content is locked once recipients are enrolled or the campaign is activated. Create a new campaign to use a different sequence.</p>}
      <button className="ws-button ws-primary" disabled={busy}>{busy?"Saving…":current?"Save changes":"Create campaign"}</button>
    </form>
  </section>;
}
function TemplateLibrary({templates,refresh}:{templates:Template[];refresh:()=>Promise<void>}){
  const [edit,setEdit]=useState<Template|null>(null),[open,setOpen]=useState(false),[name,setName]=useState(""),[subject,setSubject]=useState(""),[body,setBody]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[info,setInfo]=useState("");
  function start(t?:Template){setEdit(t||null);setName(t?.name||"");setSubject(t?.subject||firstStep.subject);setBody(t?.body||firstStep.body);setOpen(true);setError("");}
  async function save(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await api(edit?"campaign-templates/"+edit.id:"campaign-templates",edit?"PUT":"POST",{name,subject,body});setOpen(false);setInfo("Template saved.");await refresh();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function remove(t:Template){if(!confirm("Delete "+t.name+" from the library? Existing campaign sequences will be kept."))return;setBusy(true);try{await api("campaign-templates/"+t.id,"DELETE",{});await refresh();setInfo("Template deleted.");}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <>
    <div className="camp-section-title"><div><h2>Template library</h2><p className="ws-muted">Save reusable email copy and personalize it from lead and business fields.</p></div><button className="ws-button ws-primary" onClick={()=>start()}>＋ New template</button></div>
    {error&&<Notice error>{error}</Notice>}{info&&<Notice>{info}</Notice>}
    {open&&<section className="ws-card"><div className="ws-card-heading"><h2>{edit?"Edit template":"New template"}</h2><button className="ws-button ws-small" onClick={()=>setOpen(false)}>Cancel</button></div><form className="ws-form" onSubmit={save}>
      <label>Name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><Variables/>
      <label>Subject<input required maxLength={150} value={subject} onChange={e=>setSubject(e.target.value)}/></label><label>Message<textarea required rows={7} maxLength={1500} value={body} onChange={e=>setBody(e.target.value)}/></label>
      <button disabled={busy} className="ws-button ws-primary">{busy?"Saving…":"Save template"}</button>
    </form></section>}
    {templates.length?<div className="camp-template-grid">{templates.map(t=><article className="ws-card camp-template-card" key={t.id}><h3>{t.name}</h3><p><strong>{t.subject}</strong></p><p className="camp-template-body">{t.body}</p><div className="ws-row-actions"><button className="ws-button ws-small" onClick={()=>start(t)}>Edit</button><button disabled={busy} className="ws-button ws-small ws-danger" onClick={()=>remove(t)}>Delete</button></div></article>)}</div>:<section className="ws-card"><Empty title="Your template library is empty" description="Create a reusable introduction or follow-up to speed up campaign setup." action={<button className="ws-button ws-primary" onClick={()=>start()}>Create template</button>}/></section>}
  </>;
}
function CampaignCard({c}:{c:Campaign}){
  const progress=c.recipients?Math.round((c.finished/c.recipients)*100):0;
  return <Link href={"/campaigns?id="+c.id} className="ws-card camp-card"><div className="camp-card-top"><Status value={c.status}/><span className="ws-muted">{c.steps} step{c.steps===1?"":"s"}</span></div><h3>{c.name}</h3><p>{c.goal||"No campaign goal set."}</p>
    <div className="camp-card-metrics"><div><strong>{c.recipients}</strong><small>Recipients</small></div><div><strong>{c.sent}</strong><small>Marked sent</small></div><div><strong>{c.due}</strong><small>Due now</small></div></div>
    <div className="camp-progress"><span style={{width:progress+"%"}}/></div><div className="camp-card-bottom"><span>{progress}% sequences completed</span><strong>Open campaign →</strong></div>
  </Link>;
}
function Metrics({data}:{data:CampaignDetail}){
  const c=data.campaign;
  const metrics=[["Recipients",c.recipients],["Marked sent",c.sent],["Replied or later",c.replies],["Meeting or won",c.meetings],["Won",c.wins],["Due now",c.due]];
  const rate=c.recipients?Math.round(c.wins/c.recipients*1000)/10:0;
  const max=Math.max(1,...data.series.map(s=>s.sent));
  return <>
    <div className="camp-metrics">{metrics.map(([label,value])=><div className="ws-card camp-kpi" key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    <div className="camp-analytics">
      <section className="ws-card"><div className="ws-card-heading"><div><h2>Manual outreach activity</h2><small className="ws-muted">Last 30 UTC days · confirmed sends only</small></div><strong>{data.series.reduce((s,d)=>s+d.sent,0)} <small className="ws-muted">sent</small></strong></div>
        <div className="camp-chart" role="img" aria-label={data.series.map(s=>s.day+": "+s.sent+" confirmed sends").join(", ")}>{data.series.map(d=><div className="camp-chart-col" key={d.day} title={shortDay(d.day)+": "+d.sent}><div className="camp-chart-bar" style={{height:(d.sent/max*100)+"%"}} data-zero={d.sent===0}/></div>)}</div>
        <div className="camp-chart-labels"><span>{shortDay(data.series[0]?.day||todayISO())}</span><span>{shortDay(data.series.at(-1)?.day||todayISO())}</span></div>
      </section>
      <section className="ws-card camp-conversion"><h2>Recorded conversion</h2><strong className="camp-conversion-value">{rate}%</strong><p>{c.wins} of {c.recipients} campaign recipients marked won.</p>
        <div className="camp-funnel">{[["Enrolled",c.recipients],["Contacted via campaign",c.contacted],["Replied or later",c.replies],["Won",c.wins]].map(([label,v])=><div key={label}><span>{label}</span><div><i style={{width:(c.recipients?Number(v)/c.recipients*100:0)+"%"}}/></div><b>{v}</b></div>)}</div>
        <small className="ws-muted">Latest manually recorded outcomes; no email opens, clicks, or causal attribution.</small>
      </section>
    </div>
  </>;
}
function EnrollPanel({data,onClose,onDone}:{data:CampaignDetail;onClose:()=>void;onDone:()=>void}){
  const [leads,setLeads]=useState<Lead[]|null>(null),[query,setQuery]=useState(""),[selected,setSelected]=useState<number[]>([]),[start,setStart]=useState(todayISO),[error,setError]=useState(""),[busy,setBusy]=useState(false),[total,setTotal]=useState(0);
  useEffect(()=>{let active=true;(async()=>{
    try{const first=await api<{leads:Lead[];total:number}>("leads");let rows=first.leads;while(rows.length<first.total&&rows.length<2000){const next=await api<{leads:Lead[]}>("leads?offset="+rows.length);if(!next.leads.length)break;rows=rows.concat(next.leads);}if(active){setTotal(first.total);setLeads(Array.from(new Map(rows.map(l=>[l.id,l])).values()));}}catch(e){if(active)setError((e as Error).message);}
  })();return()=>{active=false;};},[]);
  const known=new Set(data.members.map(m=>m.lead_id));
  const eligible=(leads||[]).filter(l=>["new","contacted"].includes(l.stage)&&l.source!=="demo"&&!known.has(l.id)&&[l.name,l.company,l.city,l.industry].some(v=>(v||"").toLowerCase().includes(query.toLowerCase())));
  async function submit(e:FormEvent){e.preventDefault();if(!selected.length)return;setBusy(true);setError("");try{await api("campaigns/"+data.campaign.id+"/enroll","POST",{lead_ids:selected,start_on:start});onDone();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <section className="ws-card"><div className="ws-card-heading"><h2>Enroll leads</h2><button className="ws-button ws-small" onClick={onClose}>Close</button></div>
    <p className="ws-muted">New or contacted leads only. Select up to 100 per enrollment. First step is scheduled relative to the start date.</p>{error&&<Notice error>{error}</Notice>}
    {!leads?<Loading/>:<form className="ws-form" onSubmit={submit}>
      <div className="ws-form-grid"><label>Find leads<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search company, industry or city"/></label><label>Start date<input required type="date" min={todayISO()} value={start} onChange={e=>setStart(e.target.value)}/></label></div>
      {total>leads.length&&<small className="ws-muted">Showing {leads.length} of {total} leads.</small>}
      <div className="camp-enroll-toolbar"><strong>{selected.length} selected</strong><button type="button" className="ws-button ws-small" onClick={()=>setSelected(eligible.slice(0,100).map(l=>l.id))}>Select first 100</button><button type="button" className="ws-button ws-small" onClick={()=>setSelected([])}>Clear</button></div>
      <div className="camp-enroll-list">{eligible.map(l=><label className="camp-enroll-row" key={l.id}><input type="checkbox" checked={selected.includes(l.id)} onChange={()=>setSelected(s=>s.includes(l.id)?s.filter(x=>x!==l.id):s.length<100?[...s,l.id]:s)}/><span><strong>{display(l)}</strong><small>{[l.industry,l.city].filter(Boolean).join(" · ")}</small></span><Stage value={l.stage}/></label>)}{!eligible.length&&<p className="ws-muted">No eligible leads match. Add real leads in the CRM first.</p>}</div>
      <button className="ws-button ws-primary" disabled={busy||!selected.length}>{busy?"Enrolling…":"Enroll "+selected.length+" leads"}</button>
    </form>}
  </section>;
}
function RecipientRow({m,c,onAction,busy,onDraft}:{m:Recipient;c:Campaign;onAction:(path:string,method:string,data:unknown)=>Promise<void>;busy:boolean;onDraft:(task:number)=>void}){
  const [schedule,setSchedule]=useState(false),[due,setDue]=useState(m.due_on||todayISO());
  const enabled=c.status==="active"&&m.status==="active"&&["new","contacted"].includes(m.stage)&&!!m.task_id;
  const blocked=m.status==="active"&&!["new","contacted"].includes(m.stage);
  const editable=!!m.task_id&&m.status==="active"&&["new","contacted"].includes(m.stage)&&c.status!=="completed";
  return <tr>
    <td><Link className="crm-lead-link" href={"/leads/"+m.lead_id}>{display(m)}</Link><small>{m.city||"No city"}</small></td>
    <td><Stage value={m.stage}/><small>{m.outcome!=="none"?"Recorded: "+m.outcome:m.status}</small></td>
    <td>{m.position?"Step "+m.position:m.status==="completed"?"Sequence finished":"—"}<small>{m.sent} marked sent</small></td>
    <td>{m.due_on?<span className={"camp-date "+(m.due_on<todayISO()&&enabled?"late":"")}>{shortDay(m.due_on)}</span>:"—"}{blocked&&<small className="ws-muted">Stopped by CRM stage</small>}</td>
    <td>
      <div className="ws-row-actions">
        {m.draft_id?<Link className="ws-button ws-small" href={"/outreach?draft="+m.draft_id}>Review draft</Link>:enabled&&<button disabled={busy} className="ws-button ws-primary ws-small" onClick={()=>onDraft(m.task_id!)}>Create draft</button>}
        {editable&&<button disabled={busy} className="ws-button ws-small" onClick={()=>{setDue(m.due_on||todayISO());setSchedule(!schedule);}}>Reschedule</button>}
        {enabled&&<button disabled={busy} className="ws-button ws-small" onClick={()=>{if(confirm("Skip this step and schedule the next one? No message will be sent."))onAction("campaign-tasks/"+m.task_id+"/skip","POST",{today:todayISO()});}}>Skip</button>}
      </div>
      {schedule&&<form className="camp-reschedule" onSubmit={async e=>{e.preventDefault();await onAction("campaign-tasks/"+m.task_id,"PATCH",{due_on:due});setSchedule(false);}}><input type="date" min={todayISO()} value={due} required onChange={e=>setDue(e.target.value)}/><button className="ws-button ws-small" disabled={busy}>Save date</button></form>}
      <select aria-label={"Record outcome for "+display(m)} disabled={busy} value="" onChange={e=>{const outcome=e.target.value;if(outcome&&confirm(outcome==="stop"?"Stop this recipient's future campaign steps?":"Record "+outcome+" and update the CRM stage? This cancels future steps."))onAction("campaigns/"+c.id+"/members/"+m.id,"PATCH",{outcome});}}>
        <option value="">Record outcome…</option>{["replied","meeting","won","lost",...(m.status==="active"&&m.outcome==="none"?["stop"]:[])].map(x=><option key={x} value={x}>{x}</option>)}
      </select>
    </td>
  </tr>;
}
function DetailView({data,templates,refresh}:{data:CampaignDetail;templates:Template[];refresh:()=>Promise<void>}){
  const router=useRouter(),c=data.campaign;
  const [edit,setEdit]=useState(false),[enroll,setEnroll]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[info,setInfo]=useState(""),[filter,setFilter]=useState("all"),[query,setQuery]=useState("");
  async function action(path:string,method:string,body:unknown){setBusy(true);setError("");setInfo("");try{await api(path,method,body);await refresh();setInfo("Campaign updated.");}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function draft(task:number){setBusy(true);setError("");try{const r=await api<{draft_id:number}>("campaign-tasks/"+task+"/draft","POST",{});router.push("/outreach?draft="+r.draft_id);}catch(e){setError((e as Error).message);setBusy(false);}}
  const items=data.members.filter(m=>(filter==="all"||m.status===filter||m.outcome===filter||(filter==="due"&&m.status==="active"&&["new","contacted"].includes(m.stage)&&m.due_on&&m.due_on<=todayISO()&&c.status==="active"))&&[m.name,m.company,m.city].some(v=>(v||"").toLowerCase().includes(query.toLowerCase())));
  return <>
    <Link className="ws-link" href="/campaigns">← All campaigns</Link>
    <div className="camp-detail-header"><div><div className="camp-title-line"><h1>{c.name}</h1><Status value={c.status}/></div><p>{c.goal||"Manual email sequence"}</p></div>
      <div className="ws-row-actions">
      {c.status!=="completed"&&<><button className="ws-button" disabled={busy} onClick={()=>{setEdit(!edit);setEnroll(false);}}>Edit</button><button className="ws-button" disabled={busy} onClick={()=>{setEnroll(!enroll);setEdit(false);}}>＋ Enroll leads</button>
      <button className="ws-button ws-primary" disabled={busy} onClick={()=>action("campaigns/"+c.id,"PATCH",{status:c.status==="active"?"paused":"active"})}>{c.status==="active"?"Pause":c.status==="paused"?"Resume":"Activate campaign"}</button>
      <button className="ws-button ws-danger" disabled={busy} onClick={()=>{if(confirm("Complete this campaign? Pending steps will be cancelled. All outreach history and outcomes remain available."))action("campaigns/"+c.id,"PATCH",{status:"completed"});}}>Complete</button></>}
      </div>
    </div>
    {error&&<Notice error>{error}</Notice>}{info&&<Notice>{info}</Notice>}
    {c.status==="draft"&&<Notice>Set up the sequence and enroll recipients, then activate when ready. Activating schedules work; it does not send messages.</Notice>}
    {c.status==="paused"&&<Notice>Campaign paused. Scheduled dates are preserved; resume to prepare and mark campaign drafts sent.</Notice>}
    {edit&&<CampaignEditor current={data} templates={templates} onCancel={()=>setEdit(false)} onSaved={()=>{setEdit(false);refresh();}}/>}
    {enroll&&<EnrollPanel data={data} onClose={()=>setEnroll(false)} onDone={()=>{setEnroll(false);refresh();setInfo("Recipients enrolled.");}}/>}
    <Metrics data={data}/>
    <section className="ws-card"><div className="ws-card-heading"><h2>Sequence roadmap</h2><span className="ws-muted">{data.steps.length} email steps</span></div><div className="camp-roadmap">{data.steps.map((s,i)=><div key={s.id||i}><span className="camp-step-number">{i+1}</span><div><strong>{s.subject}</strong><small>{i===0?"Start + ":"Wait "}{s.delay_days} day{s.delay_days===1?"":"s"}</small><details><summary>View message</summary><p className="camp-template-body">{s.body}</p></details></div></div>)}</div></section>
    <section className="ws-card"><div className="ws-card-heading"><div><h2>Recipients & follow-ups</h2><small className="ws-muted">Record outcomes here to stop the sequence and update the CRM.</small></div><div className="camp-table-filters"><input aria-label="Search recipients" placeholder="Search recipients" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Recipient filter" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","due","active","completed","stopped","replied","meeting","won","lost"].map(x=><option key={x} value={x}>{x==="all"?"All recipients":x}</option>)}</select></div></div>
      {items.length?<div className="ws-table-wrap"><table className="ws-table camp-recipient-table"><thead><tr><th>Recipient</th><th>CRM / outcome</th><th>Sequence</th><th>Due date</th><th>Actions</th></tr></thead><tbody>{items.map(m=><RecipientRow key={m.id} m={m} c={c} busy={busy} onAction={action} onDraft={draft}/>)}</tbody></table></div>:<Empty title="No matching recipients" description="Enroll eligible CRM leads or adjust the filter." action={c.status!=="completed"?<button className="ws-button ws-primary" onClick={()=>setEnroll(true)}>Enroll leads</button>:undefined}/>}
    </section>
    <section className="ws-card"><div className="ws-card-heading"><h2>Sequence activity</h2><span className="ws-muted">Latest 200 steps</span></div>{data.tasks.length?<div className="ws-table-wrap"><table className="ws-table"><thead><tr><th>Recipient</th><th>Step</th><th>Due date</th><th>Status</th><th>Draft</th></tr></thead><tbody>{data.tasks.map(t=><tr key={t.id}><td><Link href={"/leads/"+t.lead_id} className="ws-link">{display(t)}</Link></td><td>{t.position}</td><td>{shortDay(t.due_on)}</td><td><Status value={t.status}/></td><td>{t.draft_id?<Link className="ws-link" href={"/outreach?draft="+t.draft_id}>View outreach ↗</Link>:"—"}</td></tr>)}</tbody></table></div>:<p className="ws-muted">Sequence history appears after enrollment.</p>}</section>
  </>;
}
function Campaigns(){
  const router=useRouter(),params=useSearchParams(),cid=params.get("id"),isTemplates=params.get("tab")==="templates";
  const [campaigns,setCampaigns]=useState<Campaign[]|null>(null),[templates,setTemplates]=useState<Template[]>([]),[detail,setDetail]=useState<CampaignDetail|null>(null),[creating,setCreating]=useState(false),[error,setError]=useState(""),[filter,setFilter]=useState("all"),[query,setQuery]=useState("");
  async function refreshTemplates(){const d=await api<{templates:Template[]}>("campaign-templates");setTemplates(d.templates);}
  async function refreshDetail(){if(cid){const d=await api<CampaignDetail>("campaigns/"+cid+"?today="+todayISO());setDetail(d);}const c=await api<{campaigns:Campaign[]}>("campaigns?today="+todayISO());setCampaigns(c.campaigns);}
  useEffect(()=>{let active=true;Promise.all([api<{campaigns:Campaign[]}>("campaigns?today="+todayISO()),api<{templates:Template[]}>("campaign-templates"),cid?api<CampaignDetail>("campaigns/"+cid+"?today="+todayISO()):Promise.resolve(null)]).then(([c,t,d])=>{if(active){setCampaigns(c.campaigns);setTemplates(t.templates);setDetail(d);setError("");setCreating(false);}}).catch(e=>{if(active)setError(e instanceof ApiError?e.message:"Could not load campaigns.");});return()=>{active=false;};},[cid,isTemplates]);
  if(error)return <><Notice error>{error}</Notice><Link className="ws-link" href="/campaigns">Back to campaigns</Link></>;
  if(!campaigns||cid&&String(detail?.campaign.id)!==cid)return <Loading/>;
  if(cid&&detail)return <DetailView key={cid} data={detail} templates={templates} refresh={refreshDetail}/>;
  const visible=campaigns.filter(c=>(filter==="all"||c.status===filter)&&(c.name+" "+c.goal).toLowerCase().includes(query.toLowerCase()));
  return <>
    <PageHeading title="Campaigns" subtitle="Build email sequences, organize recipients and track real outcomes." action={<Link className="ws-button" href="/today">View today’s tasks →</Link>}/>
    <div className="camp-tabs"><Link className={!isTemplates?"selected":""} href="/campaigns">Campaigns <small>{campaigns.length}</small></Link><Link className={isTemplates?"selected":""} href="/campaigns?tab=templates">Templates <small>{templates.length}</small></Link></div>
    {isTemplates?<TemplateLibrary templates={templates} refresh={refreshTemplates}/>:<>
      <div className="camp-summary">{[["Active campaigns",campaigns.filter(c=>c.status==="active").length],["Recipients enrolled",campaigns.reduce((s,c)=>s+c.recipients,0)],["Due campaign tasks",campaigns.reduce((s,c)=>s+c.due,0)],["Wins recorded",campaigns.reduce((s,c)=>s+c.wins,0)]].map(([label,n])=><div className="ws-card camp-kpi" key={label}><small>{label}</small><strong>{n}</strong></div>)}</div>
      <div className="camp-section-title"><div><h2>Your campaigns</h2><p className="ws-muted">Review and send each email in your own email app.</p></div><button className="ws-button ws-primary" onClick={()=>setCreating(!creating)}>＋ New campaign</button></div>
      {creating&&<CampaignEditor templates={templates} onCancel={()=>setCreating(false)} onSaved={id=>{setCreating(false);router.push("/campaigns?id="+id);}}/>}
      <div className="camp-table-filters"><input aria-label="Search campaigns" placeholder="Search campaigns" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Campaign status" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","draft","active","paused","completed"].map(s=><option key={s} value={s}>{s==="all"?"All statuses":s}</option>)}</select></div>
      {visible.length?<div className="camp-card-grid">{visible.map(c=><CampaignCard c={c} key={c.id}/>)}</div>:<section className="ws-card"><Empty title={campaigns.length?"No matching campaigns":"Create your first campaign"} description="Build a personalized introduction and follow-up sequence from your CRM." action={<button className="ws-button ws-primary" onClick={()=>setCreating(true)}>Create campaign</button>}/></section>}
    </>}
  </>;
}
export default function Page(){return <Suspense fallback={<Loading/>}><Workspace><Campaigns/></Workspace></Suspense>;}
