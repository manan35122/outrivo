"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect,useState} from "react";
import {Workspace,PageHeading,Notice,Loading,Empty,Stage,useActiveTeam} from "@/components/workspace";
import {api,date} from "@/lib/api";
import {type DailyPlan,todayISO,shortDay} from "@/lib/campaigns";

function Today(){
  const router=useRouter();
  const team=useActiveTeam();
  const [plan,setPlan]=useState<DailyPlan|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(false),[busy,setBusy]=useState<number|null>(null);
  async function refresh(){setError("");try{setPlan(await api<DailyPlan>("daily-plan?today="+todayISO()));}catch(e){setError((e as Error).message);}}
  useEffect(()=>{queueMicrotask(refresh);},[]);
  async function generate(){setLoading(true);setError("");try{setPlan(await api<DailyPlan>("daily-plan","POST",{today:todayISO()}));}catch(e){setError((e as Error).message);}finally{setLoading(false);}}
  async function draft(id:number){setBusy(id);setError("");try{const d=await api<{draft_id:number}>("campaign-tasks/"+id+"/draft","POST",{});router.push("/outreach?draft="+d.draft_id);}catch(e){setError((e as Error).message);setBusy(null);}}
  const items=plan?.items||[], overdue=items.filter(i=>i.due_on<todayISO()).length,scheduled=items.filter(i=>i.kind==="campaign").length;
  return <>
    <PageHeading title="Today" subtitle={shortDay(todayISO())+" · Your daily sales action plan"} action={!team&&<button className="ws-button ws-primary" disabled={loading||!items.length||(plan?.attempts??0)>=3} onClick={generate}>{loading?"Prioritizing…":"✦ "+(plan?.guidance?"Refresh AI plan":"Prioritize with AI")}</button>}/>
    {error&&<Notice error>{error}</Notice>}
    {!plan?<>{error?<button className="ws-button" onClick={refresh}>Retry</button>:<Loading/>}</>:<>
      <div className="camp-summary"><div className="ws-card camp-kpi"><small>Tasks ready</small><strong>{items.length}</strong></div><div className="ws-card camp-kpi"><small>Overdue</small><strong className={overdue?"camp-overdue-number":""}>{overdue}</strong></div><div className="ws-card camp-kpi"><small>Campaign follow-ups</small><strong>{scheduled}</strong></div><div className="ws-card camp-kpi"><small>CRM follow-ups</small><strong>{items.length-scheduled}</strong></div></div>
      <section className="ws-card camp-plan"><div className="ws-card-heading"><div><h2>Priority plan</h2><small className="ws-muted">{plan.guidance?"AI-guided order · live task list":"Oldest due date first · live task list"}</small></div><button className="ws-button ws-small" onClick={refresh}>Refresh tasks</button></div>
        {plan.guidance?<div className="camp-guidance"><p>{plan.guidance}</p>{plan.generated_at&&<small>Generated {date(plan.generated_at)}. New tasks may need reprioritization.</small>}</div>:items.length>0&&!team?<p className="ws-muted">Use AI to organize the due tasks and suggest an efficient order. Your tasks remain available if AI is unavailable.</p>:null}
        {(scheduled>=100||items.length-scheduled>=100)&&<Notice>Showing up to 100 campaign tasks and 100 CRM follow-ups. Open Campaigns or Leads for the full list.</Notice>}
        {items.length?<div className="camp-plan-list">{items.map((item,index)=><article className="camp-plan-row" key={item.key}><span className="camp-plan-number">{String(index+1).padStart(2,"0")}</span><div><div className="camp-plan-title"><strong>{item.title}</strong><span className={"camp-date "+(item.due_on<todayISO()?"late":"")}>{item.due_on<todayISO()?"Overdue":"Today"} · {shortDay(item.due_on)}</span></div><small>{item.kind==="campaign"?item.campaign_name:"CRM follow-up"} {item.stage&&<Stage value={item.stage}/>}</small></div><div className="ws-row-actions">{item.kind==="campaign"?<>{item.draft_id?<Link className="ws-button ws-primary ws-small" href={"/outreach?draft="+item.draft_id}>Review draft</Link>:<button className="ws-button ws-primary ws-small" disabled={busy!==null} onClick={()=>draft(item.id!)}>{busy===item.id?"Creating…":"Create draft"}</button>}<Link className="ws-button ws-small" href={"/campaigns?id="+item.campaign_id}>Campaign</Link></>:<Link className="ws-button ws-primary ws-small" href={"/leads/"+item.lead_id}>Open lead</Link>}</div></article>)}</div>:<Empty title="You're caught up" description="Enroll campaign recipients or schedule a follow-up date in the CRM to create your next tasks." action={<Link className="ws-button ws-primary" href="/campaigns">Create campaign</Link>}/>}
      </section>
      <section className="ws-card camp-plan-footer"><div><h2>Plan ahead</h2><p className="ws-muted">Create more sequences or review your pipeline. Scheduled work appears here when due.</p></div><div className="ws-row-actions"><Link className="ws-button" href="/leads">CRM pipeline</Link><Link className="ws-button ws-primary" href="/campaigns">Campaigns</Link></div></section>
    </>}
  </>;
}
export default function Page(){return <Workspace><Today/></Workspace>;}
