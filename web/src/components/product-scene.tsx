"use client";

import { useState } from "react";
import Sculpture from "./sculpture";

const views = [
  { id: "pipeline", label: "Pipeline" },
  { id: "assistant", label: "AI assistant" },
  { id: "outreach", label: "Outreach" },
] as const;
type View = (typeof views)[number]["id"];

const sampleLeads = [
  { initials: "N", name: "Northstar Dental", city: "Lahore", stage: "New", color: "mint" },
  { initials: "O", name: "Oak & Co.", city: "Islamabad", stage: "Contacted", color: "gold" },
  { initials: "S", name: "Studio Atlas", city: "Karachi", stage: "Meeting", color: "blue" },
];

export function DemoPipeline({ compact = false }: { compact?: boolean }) {
  return (
    <div className={"demo-pipeline" + (compact ? " demo-compact" : "")}>
      <div className="demo-metric-row">
        <div><small>Total leads</small><b>24</b><span>In your pipeline</span></div>
        <div><small>Drafts</small><b>8</b><span>Ready to review</span></div>
        <div><small>Meetings</small><b>3</b><span>Scheduled</span></div>
      </div>
      <div className="demo-list-head"><strong>Recent leads</strong><span>Stage</span></div>
      {sampleLeads.map((lead) => (
        <div className="demo-lead-row" key={lead.name}>
          <div className={"demo-company-icon " + lead.color}>{lead.initials}</div>
          <div className="demo-lead-name"><strong>{lead.name}</strong><small>{lead.city}</small></div>
          <span className={"demo-stage stage-" + lead.color}>{lead.stage}</span>
        </div>
      ))}
    </div>
  );
}

export function DemoAssistant() {
  return (
    <div className="demo-assistant">
      <div className="demo-message user">Find dental clinics in Lahore for my design agency.</div>
      <div className="demo-agent-label"><span className="brand-mark mini" aria-hidden="true" /> Outrivo</div>
      <div className="demo-message agent">
        <strong>Let’s build your prospect list.</strong>
        <p>I can search public business listings, save relevant leads, and help draft an introduction for you to review.</p>
        <div className="demo-inline-result"><span className="demo-result-icon">✓</span><div><b>Lead search</b><small>Review public business listings</small></div><span>↗</span></div>
      </div>
      <div className="demo-compose"><span>Ask Outrivo a question…</span><span className="demo-send">↑</span></div>
    </div>
  );
}

export function DemoOutreach() {
  return (
    <div className="demo-outreach">
      <div className="demo-draft-header"><div className="demo-company-icon mint">N</div><div><b>Northstar Dental</b><small>Email draft</small></div><span className="demo-stage stage-gold">Draft</span></div>
      <div className="demo-draft-copy">
        <strong>A better online experience for your clinic</strong>
        <p>Hi Northstar team,</p>
        <p>I work with local businesses to create clearer websites that make it easier for customers to get in touch. I’d love to hear about your plans for the year ahead.</p>
        <p>Would you be open to a quick introduction?</p>
      </div>
      <div className="demo-draft-footer"><span>Review before sending</span><span className="demo-primary">Open email ↗</span></div>
    </div>
  );
}

export default function ProductScene() {
  const [view,setView]=useState<View>("pipeline");
  const [paused,setPaused]=useState(false);
  return <div className="orbit-demo">
    <div className="orbit-stage">
      <Sculpture step={views.findIndex(item=>item.id===view)} paused={paused}/>
      <button className="orbit-pause" type="button" aria-label={paused?"Play animation":"Pause animation"} onClick={()=>setPaused(!paused)}>
        <svg viewBox="0 0 20 20" width="16" height="16" fill="currentColor" aria-hidden="true"><path d={paused?"M6 3L17 10 6 17Z":"M5 4h3v12H5zM12 4h3v12h-3z"}/></svg>
      </button>
      <div className="orbit-card" aria-live="polite">
        <div key={view} className="orbit-copy">
          <div className="orbit-head"><span className="orbit-initial">N</span><div><strong>Northstar Dental</strong><small>Lahore · Sample lead</small></div></div>
          {view==="pipeline"?<div className="orbit-row"><span>New lead</span><i/>Contacted<i/>Meeting</div>:
           view==="assistant"?<p>Ask about their online booking process before suggesting a redesign.</p>:
           <p>Hi Northstar team, how do patients book appointments on your website today?</p>}
        </div>
      </div>
    </div>
    <div className="scene-tabs" role="group" aria-label="Preview the sales workflow">
      {views.map(item=><button type="button" key={item.id} className={view===item.id?"active":""} aria-pressed={view===item.id} onClick={()=>setView(item.id)}>{item.label}</button>)}
    </div>
  </div>;
}
