"use client";
import Link from "next/link";
import {useEffect,useState,type FormEvent} from "react";
import {Workspace,PageHeading,Notice,Loading,Empty,useAccount} from "@/components/workspace";
import {api,chooseTeam,selectedTeam,date,type TeamSummary} from "@/lib/api";
type Profile={name:string;offer:string;target_market:string;location:string};
type Invitation={id:number;expires_at:string;email?:string;team_name?:string};
type Details={team:TeamSummary&Profile;members:{id:string;name:string;role:string;joined_at:string}[];invites:Invitation[]};
const blank={name:"",offer:"",target_market:"",location:""};
function TeamPage(){
  const account=useAccount();
  const [list,setList]=useState<{teams:TeamSummary[];invites:Invitation[]}|null>(null);
  const [selected,setSelected]=useState(""),[details,setDetails]=useState<Details|null>(null);
  const [form,setForm]=useState<Profile>(blank),[creating,setCreating]=useState(false),[email,setEmail]=useState("");
  const [error,setError]=useState(""),[info,setInfo]=useState(""),[busy,setBusy]=useState(false);
  async function refresh(id?:string){
    const next=await api<{teams:TeamSummary[];invites:Invitation[]}>("teams");setList(next);
    const choice=id===undefined?(selected||selectedTeam()||next.teams[0]?.id||""):id;
    if(choice&&next.teams.some(t=>t.id===choice)){
      const d=await api<Details>("teams/"+choice);setSelected(choice);setDetails(d);
      setForm({name:d.team.name,offer:d.team.offer,target_market:d.team.target_market,location:d.team.location});
    }else{setSelected("");setDetails(null);}
  }
  useEffect(()=>{queueMicrotask(()=>refresh().catch(e=>setError(e.message)));},[]); // eslint-disable-line react-hooks/exhaustive-deps
  async function action(fn:()=>Promise<unknown>,message:string,id?:string){
    setBusy(true);setError("");setInfo("");
    try{await fn();await refresh(id);setInfo(message);}catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  async function save(e:FormEvent){
    e.preventDefault();
    if(creating){
      setBusy(true);setError("");
      try{const r=await api<{id:string}>("teams","POST",form);setCreating(false);await refresh(r.id);setInfo("Team created. Invite a teammate or open the shared workspace.");}
      catch(e){setError((e as Error).message);}finally{setBusy(false);}
    }else await action(()=>api("teams/"+selected,"PATCH",form),"Team settings saved.");
  }
  function open(id:string){chooseTeam(id);
    // A full navigation resets stale CRM state when changing tenant.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    location.assign("/dashboard");}
  return <>
    <PageHeading title="Team workspaces" subtitle="Collaborate on a shared pipeline without exposing personal contacts or conversations." action={<button className="ws-button ws-primary" disabled={!account.email_verified||busy} onClick={()=>{setCreating(true);setForm(blank);setDetails(null);setSelected("");}}>＋ Create team</button>}/>
    {error&&<Notice error>{error}</Notice>}{info&&<Notice>{info}</Notice>}
    {!account.email_verified&&<Notice>Verify your email before creating or joining a team. <Link href="/settings">Account settings →</Link></Notice>}
    {!list?<Loading/>:<>
      <section className="ws-card p4-team-list"><div className="ws-card-heading"><h2>Your workspaces</h2><button className="ws-button ws-small" disabled={busy} onClick={()=>action(()=>Promise.resolve(),"Workspaces refreshed.")}>Refresh</button></div>
      <div className="p4-workspace-row"><div><strong>Personal</strong><small>Private leads, assistant and account settings</small></div><button className="ws-button ws-small" onClick={()=>open("")}>Open</button></div>
      {list.teams.map(t=><div className={"p4-workspace-row "+(selected===t.id?"p4-selected":"")} key={t.id}><div><strong>{t.name}</strong><small>{t.role} · shared leads and campaigns</small></div><div className="ws-row-actions"><button className="ws-button ws-small" disabled={busy} onClick={()=>{setCreating(false);action(()=>Promise.resolve(),"",t.id);}}>Manage</button><button className="ws-button ws-primary ws-small" onClick={()=>open(t.id)}>Open</button></div></div>)}
      {!list.teams.length&&<p className="ws-muted">Create a team or accept an invitation to get started.</p>}</section>
      <section className="ws-card"><div className="ws-card-heading"><h2>Invitations</h2><small className="ws-muted">Matched to your verified email</small></div>{list.invites.length?list.invites.map(i=><div className="p4-workspace-row" key={i.id}><div><strong>{i.team_name}</strong><small>Expires {date(i.expires_at)}</small></div><button className="ws-button ws-primary ws-small" disabled={busy} onClick={()=>action(async()=>{await api<{id:string}>(`teams/invitations/${i.id}/accept`,"POST",{});},"Invitation accepted. Open the team from your workspace list.")}>Accept</button></div>):<p className="ws-muted">No outstanding invitations.</p>}</section>
      {(creating||details)&&<section className="ws-card">
        <div className="ws-card-heading"><h2>{creating?"New team":details?.team.name}</h2>{creating&&<button className="ws-button ws-small" disabled={busy} onClick={()=>{setCreating(false);refresh().catch(e=>setError(e.message));}}>Cancel</button>}</div>
        {(creating||details?.team.role==="owner")?<form className="ws-form p4-form" onSubmit={save}><label>Team name<input maxLength={100} required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><div className="p4-form-grid"><label>Offer<input maxLength={200} value={form.offer} onChange={e=>setForm({...form,offer:e.target.value})}/></label><label>Target market<input maxLength={200} value={form.target_market} onChange={e=>setForm({...form,target_market:e.target.value})}/></label><label>Location<input maxLength={100} value={form.location} onChange={e=>setForm({...form,location:e.target.value})}/></label></div><button className="ws-button ws-primary" disabled={busy||!form.name.trim()}>{creating?"Create workspace":"Save team profile"}</button></form>:<p className="ws-muted">Your team owner manages invitations and business settings. Members can collaborate on shared CRM records and campaigns.</p>}
      </section>}
      {details&&<div className="ws-two"><section className="ws-card"><h2>Members</h2><p className="ws-muted">Members can view and edit team CRM data. Only the owner can manage membership.</p>{details.members.map(m=><div className="p4-workspace-row" key={m.id}><div><strong>{m.name}{m.id===account.id?" (you)":""}</strong><small>{m.role}</small></div>{m.role!=="owner"&&(details.team.role==="owner"||m.id===account.id)&&<button className="ws-button ws-small" disabled={busy} onClick={()=>{if(!confirm(m.id===account.id?"Leave this team? You will lose access to its shared data.":"Remove "+m.name+" from this team?"))return;action(async()=>{await api(`teams/${selected}/members/${m.id}`,"DELETE");if(m.id===account.id&&selectedTeam()===selected)chooseTeam("");},"Membership updated.",m.id===account.id?"":selected);}}>{m.id===account.id?"Leave":"Remove"}</button>}</div>)}</section>
      {details.team.role==="owner"&&<section className="ws-card"><h2>Invite teammates</h2><p className="ws-muted">Ask your teammate to sign in with the invited, verified email and accept under Teams. Invitations expire in seven days. No automatic email is sent.</p><form className="ws-form" onSubmit={e=>{e.preventDefault();action(async()=>{await api(`teams/${selected}/invites`,"POST",{email});setEmail("");},"Invitation created.");}}><label>Email<input type="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label><button className="ws-button ws-primary" disabled={busy}>Invite</button></form>
      {details.invites.map(i=><div className="p4-workspace-row" key={i.id}><div><strong>{i.email}</strong><small>Pending · {date(i.expires_at)}</small></div><button className="ws-button ws-small" disabled={busy} onClick={()=>action(()=>api(`teams/${selected}/invites/${i.id}`,"DELETE"),"Invitation revoked.")}>Revoke</button></div>)}</section>}</div>}
      {!creating&&!details&&!list.teams.length&&<Empty title="Work together" description="Your first team starts with its own secure, empty workspace. Your personal records stay where they are." />}
    </>}
  </>;
}
export default function Page(){return <Workspace><TeamPage/></Workspace>;}
