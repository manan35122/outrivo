"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Destination = readonly [string,string,string];

export default function JumpMenu({links}:{links:readonly Destination[]}) {
  const box=useRef<HTMLDialogElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const [query,setQuery]=useState("");
  const [index,setIndex]=useState(0);
  const choices=links.filter(([href,title])=>(title+" "+href).toLowerCase().includes(query.trim().toLowerCase()));
  function open(){
    setQuery("");setIndex(0);
    box.current?.showModal();
    field.current?.focus();
  }
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){
        e.preventDefault();
        if(box.current?.open)box.current.close();else open();
      }
    }
    window.addEventListener("keydown",shortcut);
    return()=>window.removeEventListener("keydown",shortcut);
  },[]);
  const search=<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>;
  return <>
    <button type="button" className="jump-trigger" aria-label="Jump to a page" aria-keyshortcuts="Control+k Meta+k" onClick={open}>{search}<span>Jump to…</span><kbd>Ctrl / ⌘ K</kbd></button>
    <dialog aria-label="Jump to a page" className="jump-box" ref={box} onClick={e=>{if(e.target===box.current)box.current.close();}}>
      <div>
        <div className="jump-search">{search}<input ref={field} aria-label="Search pages" placeholder="Search pages…" value={query} onChange={e=>{setQuery(e.target.value);setIndex(0);}} onKeyDown={e=>{
          if(!choices.length)return;
          if(e.key==="Enter"){e.preventDefault();box.current?.querySelectorAll("a")[index]?.click();}
          if(e.key==="ArrowUp"||e.key==="ArrowDown"){
            e.preventDefault();
            const next=(index+(e.key==="ArrowDown"?1:-1)+choices.length)%choices.length;
            setIndex(next);box.current?.querySelectorAll("a")[next]?.scrollIntoView({block:"nearest"});
          }
        }}/><button type="button" onClick={()=>box.current?.close()} aria-label="Close page search">Esc</button></div>
        <div className="jump-results">{choices.map(([href,title],i)=><Link key={href} href={href} onClick={()=>box.current?.close()} data-active={index===i} onFocus={()=>setIndex(i)}>{title}<span aria-hidden="true">↵</span></Link>)}
        {!choices.length&&<p role="status">No matching page. Try “Leads” or “Settings”.</p>}</div>
      </div>
    </dialog>
  </>;
}
