"use client";
import Link from "next/link";
import { useState } from "react";
import { api, type Lead } from "@/lib/api";

export type Preview = {
  city: string;
  category: string;
  leads:
    Array<Pick<Lead, "name" | "phone" | "email" | "website"> & {source_ref:string}>;
};

export function LeadPreview({group}:{group:Preview}) {
  const [selected,setSelected]=useState<string[]>([]);
  const [saved,setSaved]=useState<string[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [dismissed,setDismissed]=useState(false);
  const pending=group.leads.filter(l=>!saved.includes(l.source_ref));
  async function save(){
    if(!selected.length||busy)return;
    setBusy(true);
    setError("");
    try{
      const data=await api<{leads:Lead[]}>("discovery/save","POST",{
        city:group.city,category:group.category,source_refs:selected
      });
      if(data.leads.length!==selected.length||data.leads.some(l=>!l?.id))
        throw new Error("Check your pipeline before retrying. Some listings may have changed.");
      setSaved(old=>[...old,...selected]);
      setSelected([]);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="lead-preview" aria-label={"Search results in "+group.city}>
    <h3>{group.leads.length} {group.leads.length===1?"match":"matches"} in {group.city}</h3>
    {!!pending.length&&!dismissed&&<p>Which leads would you like to add to this workspace’s pipeline?</p>}
    {group.leads.map(l=>{
      const done=saved.includes(l.source_ref);
      return <div className="lead-choice" key={l.source_ref}>
        <label>
          {!done&&!dismissed&&<input type="checkbox" checked={selected.includes(l.source_ref)} disabled={busy}
            onChange={e=>setSelected(e.target.checked?[...selected,l.source_ref]:selected.filter(ref=>ref!==l.source_ref))}/>}
          <span><strong>{l.name}</strong><small>{[l.email,l.phone,l.website].filter(Boolean).join(" · ")||"No public contact listed"}</small></span>
        </label>
        {done&&<small>✓ In pipeline</small>}
        <a href={l.source_ref} target="_blank" rel="noopener noreferrer" aria-label={"Map listing for "+l.name}>Map ↗</a>
      </div>;
    })}
    {error&&<p role="alert">{error}</p>}
    {!!pending.length&&!dismissed&&<div className="lead-controls">
      <button type="button" className="ws-button ws-primary" disabled={!selected.length||busy} onClick={save}>{busy?"Adding…":"Add to pipeline"+(selected.length?" ("+selected.length+")":"")}</button>
      <button type="button" className="ws-link" disabled={busy} onClick={()=>setSelected(selected.length===pending.length?[]:pending.map(l=>l.source_ref))}>{selected.length===pending.length?"Clear selection":"Select all"}</button>
      <button type="button" className="ws-link" disabled={busy} onClick={()=>{setSelected([]);setDismissed(true);}}>Not now</button>
    </div>}
    {dismissed&&<button type="button" className="ws-link" onClick={()=>setDismissed(false)}>Review again</button>}
    {!!saved.length&&<p role="status"><Link href="/leads" className="ws-link">View pipeline →</Link> Existing matches are kept without duplicates.</p>}
    <small>Verify details before outreach. <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors · ODbL</a></small>
  </section>;
}
