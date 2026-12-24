"use client";
import {useEffect,useState,type FormEvent} from "react";
import {Notice,Loading,Empty} from "@/components/workspace";
import {api,date} from "@/lib/api";
export const SUPPORT_EMAIL="mananarshad351@gmail.com";
type Ticket={id:number;category:string;subject:string;message?:string;status:string;created_at:string;updated_at:string;requester?:string;requester_email?:string};
type Detail={ticket:Ticket;replies:{id:number;from_admin:boolean;message:string;created_at:string}[]};
const statusName=(s:string)=>s.replaceAll("_"," ");
export function SupportPanel({admin=false}:{admin?:boolean}){
 const base=admin?"admin/support":"support";
 const [tickets,setTickets]=useState<Ticket[]|null>(null),[detail,setDetail]=useState<Detail|null>(null);
 const [filter,setFilter]=useState("open"),[category,setCategory]=useState("feedback"),[subject,setSubject]=useState(""),[message,setMessage]=useState(""),[reply,setReply]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[info,setInfo]=useState("");
 async function load(status=filter){const r=await api<{tickets:Ticket[]}>(base+(admin?"?status="+status:""));setTickets(r.tickets);}
 async function select(id:number){setDetail(await api<Detail>(base+"/"+id));setReply("");}
 useEffect(()=>{queueMicrotask(()=>load().catch(e=>setError(e.message)));},[]); // eslint-disable-line react-hooks/exhaustive-deps
 async function act(fn:()=>Promise<unknown>,msg=""){setBusy(true);setError("");setInfo("");try{await fn();setInfo(msg);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 async function submit(e:FormEvent){e.preventDefault();await act(async()=>{const t=await api<{id:number}>(base,"POST",{category,subject,message});setSubject("");setMessage("");await load();await select(t.id);},"Ticket submitted. Check here for a reply.");}
 return <>
 {error&&<Notice error>{error}</Notice>}{info&&<Notice>{info}</Notice>}
 {!admin&&<div className="ws-two p4-support-top"><section className="ws-card"><h2>Contact support</h2><p className="ws-muted">For account problems, questions or suggestions, reach Outrivo directly at:</p><a className="p4-email" href={"mailto:"+SUPPORT_EMAIL}>{SUPPORT_EMAIL}</a><p className="ws-muted">You can also track your request and see replies here without leaving Outrivo.</p></section><section className="ws-card"><h2>Send feedback or ask for help</h2><form className="ws-form" onSubmit={submit}><label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="feedback">Feature feedback</option><option value="bug">Report a bug</option><option value="question">Question or help</option></select></label><label>Subject<input required maxLength={120} value={subject} onChange={e=>setSubject(e.target.value)}/></label><label>Message<textarea required maxLength={2000} rows={4} value={message} onChange={e=>setMessage(e.target.value)} placeholder="What happened, or what would improve Outrivo?"/></label><small className="ws-muted">Include a request reference if available. Never include passwords or API keys.</small><button className="ws-button ws-primary" disabled={busy||!subject.trim()||!message.trim()}>Submit ticket</button></form></section></div>}
 <div className="p4-support-grid"><section className="ws-card"><div className="ws-card-heading"><h2>{admin?"Support inbox":"Your tickets"}</h2><button className="ws-button ws-small" disabled={busy} onClick={()=>act(()=>load())}>Refresh</button></div>
 {admin&&<label className="ws-form">Status<select value={filter} onChange={e=>{setFilter(e.target.value);act(()=>load(e.target.value));}}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="all">All tickets</option></select></label>}
 {!tickets?<Loading/>:tickets.length?tickets.map(t=><button className={"p4-ticket "+(detail?.ticket.id===t.id?"p4-selected":"")} key={t.id} disabled={busy} onClick={()=>act(()=>select(t.id))}><strong>#{t.id} · {t.subject}</strong><small>{t.category} · {statusName(t.status)}{t.requester?" · "+t.requester:""}</small><small>{date(t.updated_at)}</small></button>):<Empty title="No tickets" description={admin?"No tickets match this filter.":"Your submitted requests will appear here."}/>}</section>
 <section className="ws-card">{!detail?<Empty title="Select a ticket" description="Open a request to view the conversation and status."/>:<><div className="ws-card-heading"><h2>#{detail.ticket.id} · {detail.ticket.subject}</h2><span className="p4-status">{statusName(detail.ticket.status)}</span></div>{admin&&<p className="ws-muted">{detail.ticket.requester} · <a href={"mailto:"+detail.ticket.requester_email}>{detail.ticket.requester_email}</a></p>}
 <div className="p4-message"><small>Customer · {date(detail.ticket.created_at)}</small><p>{detail.ticket.message}</p></div>
 {detail.replies.map(r=><div className={"p4-message "+(r.from_admin?"p4-message-admin":"")} key={r.id}><small>{r.from_admin?"Outrivo support":"Customer"} · {date(r.created_at)}</small><p>{r.message}</p></div>)}
 {admin&&<div className="ws-row-actions">{["open","in_progress","resolved"].map(s=><button className="ws-button ws-small" key={s} disabled={busy||detail.ticket.status===s} onClick={()=>act(async()=>{await api(base+"/"+detail.ticket.id,"PATCH",{status:s});await select(detail.ticket.id);await load();},"Status updated.")}>{statusName(s)}</button>)}</div>}
 {detail.ticket.status!=="resolved"?<form className="ws-form" onSubmit={e=>{e.preventDefault();act(async()=>{await api(base+"/"+detail.ticket.id+"/replies","POST",{message:reply});await select(detail.ticket.id);await load();},"Reply saved.");}}><label>Reply<textarea required maxLength={2000} rows={3} value={reply} onChange={e=>setReply(e.target.value)}/></label><button className="ws-button ws-primary" disabled={busy||!reply.trim()}>Send reply</button></form>:<p className="ws-muted">This ticket is resolved.</p>}</>}</section></div>
 </>;
}
