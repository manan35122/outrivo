"use client";
import Link from "next/link";
import {useState} from "react";
import {display, STAGES, type Lead} from "@/lib/api";

export function localToday(){
  const d=new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
export function FollowUp({lead}:{lead:Lead}){
  const d=lead.follow_up_on;
  if(!d)return <span className="ws-muted">Not scheduled</span>;
  const active=lead.stage!=="won"&&lead.stage!=="lost";
  const late=active&&d<localToday(), today=active&&d===localToday();
  return <span className={"crm-due "+(late?"late":today?"today":"")}><span aria-hidden="true">◷</span> {late?"Overdue · ":today?"Today · ":""}{new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric"}).format(new Date(d+"T00:00:00"))}</span>;
}
export function Fit({lead}:{lead:Lead}){
  if(lead.fit_score==null)return <span className="crm-fit empty" title="Set target market in Settings">— fit</span>;
  return <span className={"crm-fit "+(lead.fit_score>=75?"high":lead.fit_score>=40?"mid":"low")} title={(lead.score_reasons||[]).join("\n")}><i/>{lead.fit_score}<small> {lead.score_kind==="ai"?"AI":"fit"}</small></span>;
}
export function Pipeline({leads,selected,toggle,move,disabled}:{leads:Lead[];selected:number[];toggle:(id:number)=>void;move:(id:number,stage:string)=>void;disabled:boolean}){
  const [dragging,setDragging]=useState<number|null>(null);
  const [over,setOver]=useState<string|null>(null);
  return <div className="crm-board-shell">
    <p className="crm-board-hint">Drag cards to move them, or use the stage menu on each card.</p>
    <div className="crm-board">
      {STAGES.map((stage,i)=>{
        const items=leads.filter(l=>l.stage===stage);
        return <section className={"crm-lane "+(over===stage?"drag-over":"")} key={stage}
        onDragOver={e=>{if(dragging!==null&&!disabled){e.preventDefault();e.dataTransfer.dropEffect="move";setOver(stage);}}}
        onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setOver(null);}}
        onDrop={e=>{e.preventDefault();const id=dragging;setOver(null);setDragging(null);if(id!==null&&!disabled&&leads.some(l=>l.id===id&&l.stage!==stage))move(id,stage);}}>
          <header><span className={"crm-stage-dot stage-"+i}/><h3>{stage}</h3><span>{items.length}</span></header>
          <div className="crm-lane-body">{items.map(l=><article key={l.id} className={"crm-lead-card "+(dragging===l.id?"dragging":"")}
          draggable={!disabled} onDragStart={e=>{e.dataTransfer.setData("text/plain",String(l.id));e.dataTransfer.effectAllowed="move";setDragging(l.id);}}
          onDragEnd={()=>{setDragging(null);setOver(null);}}>
            <div className="crm-card-top"><input type="checkbox" aria-label={"Select "+display(l)} checked={selected.includes(l.id)} onChange={()=>toggle(l.id)}/><Fit lead={l}/></div>
            <Link href={"/leads/"+l.id} className="crm-lead-link">{display(l)}</Link>
            <p>{[l.industry,l.city].filter(Boolean).join(" · ")||"Details not supplied"}</p>
            <FollowUp lead={l}/>
            <div className="crm-card-foot"><span>{l.email?"Email available":l.phone?"Phone available":l.website?"Website listed":"No contact listed"}</span><select aria-label={"Move "+display(l)+" to stage"} disabled={disabled} value={stage} onChange={e=>move(l.id,e.target.value)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select></div>
          </article>)}{!items.length&&<div className="crm-drop-placeholder">Drop leads here</div>}</div>
        </section>;
      })}
    </div>
  </div>;
}
