"use client";
import {useRef,useState} from "react";
import {api} from "@/lib/api";
import "./delete-chat.css";

export function DeleteChat({id,title,disabled,onDeleted}:{
  id:string; title:string; disabled?:boolean; onDeleted:()=>void;
}){
  const modal=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function remove(){
    if(busy)return;
    setBusy(true);
    try{
      await api("threads/"+encodeURIComponent(id),"DELETE");
      modal.current?.close();
      onDeleted();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <>
    <button className="chat-trash" type="button" title="Delete chat" aria-label={"Delete chat "+title}
      disabled={disabled||busy} onClick={()=>{setError("");modal.current?.showModal();}}>
      <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/></svg>
    </button>
    <dialog className="chat-confirm" ref={modal} aria-label="Delete this chat?" onCancel={e=>{if(busy)e.preventDefault();}}>
      <h2>Delete this chat?</h2>
      <p><strong>{title.slice(0,80)}</strong></p>
      <p>This permanently removes the conversation and its chat memory. Your saved business profile, leads and drafts will stay.</p>
      {error&&<p role="alert">{error}</p>}
      <div><button type="button" className="ws-button" disabled={busy} onClick={()=>modal.current?.close()}>Cancel</button>
        <button type="button" className="ws-button" disabled={busy} onClick={remove}>{busy?"Deleting…":"Delete chat"}</button></div>
    </dialog>
  </>;
}
