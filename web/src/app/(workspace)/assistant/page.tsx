"use client";
import { DeleteChat } from "@/components/delete-chat";
import { LeadPreview, type Preview } from "@/components/lead-preview";
import { ChatReply } from "@/components/chat-reply";
import "./chat.css";
import Link from "next/link";
import { useLayoutEffect, useEffect, useRef, useState, type FormEvent } from "react";

import {
  WorkIcon,
  Notice,
  useAccount,
} from "@/components/workspace";
import { api, type Thread, type Turn } from "@/lib/api";
type Revision={id:number;subject:string;body:string;version:string};
type Extra={lead_previews?:Preview[];revision?:Revision;draft_ref?:number};
function DraftActions({id,revision}:{id:number;revision?:Revision}){
  const [state,setState]=useState<"idle"|"busy"|"saved">("idle");
  const [error,setError]=useState("");
  async function apply(){
    if(!revision||state!=="idle")return;
    setState("busy");setError("");
    try{
      const {body,subject,version}=revision;
      await api("outreach/"+id,"PATCH",{body,subject,version});
      setState("saved");
    }catch(e){setError((e as Error).message);setState("idle");}
  }
  return <div className="revision-actions">
    {revision&&(state==="saved"?<strong role="status">Saved in Outreach. Nothing sent.</strong>:
      <button className="ws-button ws-primary ws-small" disabled={state==="busy"} onClick={apply}>{state==="busy"?"Saving…":"Apply to draft #"+id}</button>)}
    <Link className="ws-link" href={"/outreach?draft="+id}>View in Outreach ↗</Link>
    {error&&<span role="alert">{error}</span>}
  </div>;
}
type Message = Extra & { role: "user" | "assistant"; content: string; previews?: Preview[] };
const suggestions = [
  ["users","Find leads","Find 3 dental clinics in Lahore"],
  ["chart","Review pipeline","Show my sales pipeline"],
  ["mail","Draft an email","Draft an outreach email for my latest lead"],
] as const;
function Chat() {
  const user = useAccount();

  const [id, setId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [threadList, setThreadList] = useState<Thread[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef=useRef<HTMLTextAreaElement>(null);
  const follow=useRef(true);
  const [away,setAway]=useState(false);
  function latest(){
    const log=ref.current;
    follow.current=true;
    if(log)log.scrollTop=log.scrollHeight;
    setAway(false);
  }
  const listRequest=useRef(0);
  function refresh() {
    const request=++listRequest.current;
    api<{ threads: Thread[] }>("threads")
      .then((d) => {if(request===listRequest.current)setThreadList(d.threads);})
      .catch(() => {});
  }
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setMessages([]);
      setReady(false);
      setError("");
      setInput("");
      const params = new URLSearchParams(location.search);
      const existing = params.get("thread");
      const draft = params.get("draft");
      if(!existing && draft && /^\d+$/.test(draft)){
        setInput("Improve draft #"+draft+". Make it more specific and give it a clear next step.");
        inputRef.current?.focus({preventScroll:true});
      }
      const tid = existing || "thread_" + crypto.randomUUID();
      setId(tid);
      if (existing) {
        api<{ turns: (Turn & Extra)[] }>("threads/" + encodeURIComponent(tid))
          .then((d) => {
            if (active)
              setMessages(
                d.turns.flatMap((t) => [
                  { role: "user" as const, content: t.message },
                  { role: "assistant" as const, content: t.reply, previews:t.lead_previews,revision:t.revision,draft_ref:t.draft_ref },
                ]),
              );
          })
          .catch((e) => {if(active){setError(e.message);setId("thread_"+crypto.randomUUID());window.history.replaceState(null,"","/assistant");}})
          .finally(() => active && setReady(true));
      } else setReady(true);
      refresh();
    });
    return () => {
      active = false;
    };
  }, []);
  useLayoutEffect(()=>{
    const box=inputRef.current;
    const log=ref.current;
    if(box){
      box.style.height="auto";
      box.style.height=Math.min(box.scrollHeight,132)+"px";
    }
    if(log&&follow.current)log.scrollTop=log.scrollHeight;
  },[messages,busy,input,ready]);
  useEffect(()=>{
    const log=ref.current;
    if(!log)return;
    const observer=new ResizeObserver(()=>{
      if(follow.current)log.scrollTop=log.scrollHeight;
    });
    observer.observe(log);
    return ()=>observer.disconnect();
  },[]);
  function newChat() {
    if (busy || !ready) return;
    latest();
    inputRef.current?.focus({preventScroll:true});
    setId("thread_" + crypto.randomUUID());
    setMessages([]);
    setError("");
    setInput("");
    window.history.replaceState(null,"","/assistant");
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    const message = input.trim();
    if (!message || busy || !ready) return;
    latest();
    inputRef.current?.focus({preventScroll:true});
    setBusy(true);
    setError("");
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    try {
      const d = await api<Extra & { reply: string; error?: string; blocked?: string }>(
        "chat",
        "POST",
        { user_id: user.id, thread_id: id, message },
      );
      if (d.error) throw new Error(d.reply || "The agent could not respond.");
      setMessages((prev) => [...prev, { role: "assistant", content: d.reply, previews:d.lead_previews,revision:d.revision,draft_ref:d.draft_ref }]);
      if (!d.blocked) {
        history.replaceState(
          null,
          "",
          "/assistant?thread=" + encodeURIComponent(id),
        );
        refresh();
      }
    } catch (e) {
      setMessages((prev) => prev.slice(0, -1));
      setInput(draft=>draft?message+"\n"+draft:message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ask" aria-label="Ask Outrivo">
      <header className="ask-bar">
        <span className="brand-mark" aria-hidden="true"/>
        <h1>Ask Outrivo</h1>
        {!!messages.length&&<DeleteChat id={id} title={messages[0].content} disabled={busy||!ready}
          onDeleted={()=>{listRequest.current++;setThreadList(rows=>rows.filter(t=>t.thread_id!==id));newChat();}}/>}
        <Link href="/history" className="ask-history" aria-label="Chat history"><WorkIcon name="history"/><span>History</span></Link>
        <button className="ws-button ws-primary" onClick={newChat} disabled={busy||!ready}>+ New chat</button>
      </header>
      <div className="ask-view">
        <div className="ask-log" ref={ref} role="log" aria-label="Conversation" tabIndex={0} onScroll={e=>{
          const log=e.currentTarget;
          follow.current=log.scrollHeight-log.scrollTop-log.clientHeight<48;
          setAway(!follow.current);
        }}>
          {!ready?<p className="ask-loading">Loading conversation…</p>:!messages.length&&(
            <div className="ask-welcome">
              <div className="ask-star"><WorkIcon name="spark"/></div>
              <h2>What’s your next move?</h2>
              <p>Start with a lead, a city, or a message you want to write.</p>
              <div className="ask-prompts">{suggestions.map(([icon,title,prompt])=>
                <button key={title} onClick={()=>{setInput(prompt);inputRef.current?.focus({preventScroll:true});}}><WorkIcon name={icon}/>{title}</button>)}</div>
              {!!threadList.length&&<div className="ask-recent"><h3>Pick up where you left off</h3>
                {threadList.slice(0,3).map(t=><a key={t.thread_id} href={"/assistant?thread="+encodeURIComponent(t.thread_id)}><span>{t.title}</span> ↗</a>)}
              </div>}
            </div>
          )}
          {messages.map((m,i)=>m.role==="user"?
            <div key={i} className="ask-user"><span className="sr-only">You</span>{m.content}</div>:
            <article key={i} className="ask-answer">
              <div className="ask-author"><WorkIcon name="spark"/>Outrivo</div>
              {m.previews?.length?m.previews.map((group,n)=><LeadPreview key={n} group={group}/>):<ChatReply text={m.content}/>}
              {m.draft_ref&&<DraftActions id={m.draft_ref} revision={m.revision}/>}
            </article>)}
          {busy&&<div className="ask-thinking" role="status"><WorkIcon name="spark"/>Outrivo is working<i/><i/><i/></div>}
        </div>
        {away&&<button className="ask-latest" onClick={latest}>↓ Latest messages</button>}
      </div>
      <footer className="ask-foot">
        {error&&<Notice error>{error}</Notice>}
        <form className="ask-compose" onSubmit={send}>
          <textarea ref={inputRef} aria-label="Message" value={input} onChange={e=>setInput(e.target.value)} maxLength={2000} rows={1}
            placeholder="Ask about a lead or draft a message…"
            onKeyDown={e=>{
              if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){
                e.preventDefault();
                if(!e.repeat)e.currentTarget.form?.requestSubmit();
              }
            }}/>
          <button type="submit" aria-label="Send message" disabled={busy||!ready||!input.trim()}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>
          </button>
        </form>
        <div className="ask-hint"><span>Verify contact details before outreach.</span><span>{input.length>1700?input.length+"/2000":"Enter to send · Shift + Enter for a new line"}</span></div>
      </footer>
    </section>
  );
}
export default function Page(){return <Chat/>;}
