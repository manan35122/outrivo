"use client";

import { useRef, useState, type PointerEvent } from "react";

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
  const [view, setView] = useState<View>("pipeline");
  const scene = useRef<HTMLDivElement>(null);

  function tilt(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = scene.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--rx", (4 - (event.clientY - rect.top) / rect.height * 8).toFixed(2) + "deg");
    el.style.setProperty("--ry", (-5 + (event.clientX - rect.left) / rect.width * 10).toFixed(2) + "deg");
  }
  function resetTilt() {
    scene.current?.style.setProperty("--rx", "0deg");
    scene.current?.style.setProperty("--ry", "0deg");
  }
  return (
    <div className="product-demo">
      <div className="scene-area" ref={scene} onPointerMove={tilt} onPointerLeave={resetTilt}>
        <div className="scene-grid" aria-hidden="true" />
        <div className="scene-orbit orbit-one" aria-hidden="true" />
        <div className="scene-orbit orbit-two" aria-hidden="true" />
        <div className="scene-assembly">
          <div className="scene-underlay" aria-hidden="true" />
          <div className="scene-window">
            <div className="scene-window-top">
              <div className="scene-brand"><span className="brand-mark mini" aria-hidden="true" /> outrivo<span>.</span></div>
              <div className="scene-window-right"><span className="scene-status" /><span>Sample workspace</span><span className="scene-avatar">A</span></div>
            </div>
            <div className="scene-window-content">
              <aside className="scene-sidebar" aria-hidden="true">
                <span className="scene-nav-caption">Workspace</span>
                <span className={view === "pipeline" ? "current" : ""}>▦ Overview</span>
                <span className={view === "assistant" ? "current" : ""}>✦ Assistant</span>
                <span>◎ Leads</span>
                <span className={view === "outreach" ? "current" : ""}>↗ Outreach</span>
                <span>◷ History</span>
                <span className="scene-sidebar-bottom">⚙ Settings</span>
              </aside>
              <div className="scene-screen">
                <div className="scene-heading">
                  <div><small>Workspace</small><h3>{view === "pipeline" ? "Your pipeline" : view === "assistant" ? "AI assistant" : "Outreach"}</h3></div>
                  <span className="scene-action">{view === "pipeline" ? "+ Add lead" : view === "assistant" ? "+ New chat" : "+ New draft"}</span>
                </div>
                <div className="scene-panel" key={view}>
                  {view === "pipeline" ? <DemoPipeline /> : view === "assistant" ? <DemoAssistant /> : <DemoOutreach />}
                </div>
              </div>
            </div>
          </div>
          <div className="scene-float">
            <span className="scene-float-icon">↗</span>
            <div><small>{view === "pipeline" ? "Next step" : view === "assistant" ? "Find opportunities" : "You’re in control"}</small><strong>{view === "pipeline" ? "Prepare outreach" : view === "assistant" ? "Save matching leads" : "Review your draft"}</strong></div>
          </div>
        </div>
      </div>
      <div className="scene-controls">
        <div className="scene-tabs" role="group" aria-label="Product preview">
          {views.map((item) => (
            <button type="button" key={item.id} className={view === item.id ? "active" : ""} aria-pressed={view === item.id} onClick={() => setView(item.id)}>{item.label}</button>
          ))}
        </div>
        <small>Interactive preview · sample data</small>
      </div>
    </div>
  );
}
