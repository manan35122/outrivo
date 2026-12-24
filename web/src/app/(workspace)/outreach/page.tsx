"use client";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import {
  PageHeading,
  Notice,
  Empty,
  Loading,
} from "@/components/workspace";
import { api, display, date, type Draft, type Lead } from "@/lib/api";
import {todayISO} from "@/lib/campaigns";
function Outreach() {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [filter, setFilter] = useState("all");
  const [focused,setFocused]=useState(false);
  const [show, setShow] = useState(false);
  const [edit, setEdit] = useState<number | null>(null);
  const [version,setVersion]=useState<string>();
  const [lead, setLead] = useState("");
  const [channel, setChannel] = useState("email");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function refresh() {
    try {
      const id = new URLSearchParams(window.location.search).get("draft");
      setFocused(!!id);
      const d = await api<{ outreach: Draft[] }>("outreach"+(id?"?draft_id="+encodeURIComponent(id):""));
      setDrafts(d.outreach);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    queueMicrotask(() => {
      refresh();
      const id = new URLSearchParams(location.search).get("lead");
      if (id) {
        setLead(id);
        setShow(true);
      }
    });
  }, []);
  useEffect(()=>{
    if(!show||edit||leads)return;
    let active=true;
    api<{leads:Lead[];total:number}>("leads").then(async d=>{
      if(!active)return;
      let rows=d.leads;
      while(active&&rows.length<d.total&&rows.length<2000){
        const next=await api<{leads:Lead[]}>("leads?offset="+rows.length);
        if(!next.leads.length)break;
        rows=rows.concat(next.leads);
      }
      if(active)setLeads(Array.from(new Map(rows.map(l=>[l.id,l])).values()));
    }).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[show,edit,leads]);
  function start(d?: Draft) {
    setEdit(d?.id || null);
    setVersion(d?.version);
    setLead(d ? String(d.lead_id) : "");
    setChannel(d?.channel || "email");
    setSubject(d?.subject || "");
    setBody(d?.body || "");
    setShow(true);
    setError("");
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        edit ? "outreach/" + edit : "outreach",
        edit ? "PATCH" : "POST",
        { subject, body, version, ...(!edit ? { lead_id: Number(lead), channel } : {}) },
      );
      setShow(false);
      setInfo("Draft saved. Nothing was sent.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function del(id: number) {
    if (!confirm("Delete this draft?")) return;
    try {
      await api("outreach/" + id, "DELETE", {});
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function mark(id: number) {
    if (
      !confirm(
        "Have you actually sent this message in your own email or messaging app? Outrivo will only record your confirmation.",
      )
    )
      return;
    try {
      await api("outreach/" + id + "/sent", "POST", { confirmed: true, today: todayISO() });
      setInfo("Marked sent. No message was transmitted by Outrivo.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function copy(d: Draft) {
    try {
      await navigator.clipboard.writeText(
        (d.subject ? d.subject + "\n\n" : "") + d.body,
      );
      setInfo("Draft copied.");
    } catch {
      setError("Copy failed. Select and copy the draft text manually.");
    }
  }
  const items = drafts?.filter((d) => filter === "all" || d.status === filter);
  return (
    <>
      <PageHeading
        title="Outreach"
        subtitle="Review AI-generated or manual drafts, then send through your own tools."
        action={
          <button className="ws-button ws-primary" onClick={() => start()}>
            ＋ New draft
          </button>
        }
      />
      <p className="ws-quiet-note">Review your drafts, send from your own email or messaging app, then mark them sent. Outrivo never sends automatically.</p>
      {focused&&<Link className="ws-link" href="/outreach" onClick={()=>{setFocused(false);api<{outreach:Draft[]}>("outreach").then(d=>setDrafts(d.outreach)).catch(e=>setError(e.message));}}>← All outreach drafts</Link>}
      {info && <Notice>{info}</Notice>}
      {error && <Notice error>{error}</Notice>}
      {show && (
        <section className="ws-card">
          <div className="ws-card-heading">
            <h2>{edit ? "Edit draft" : "Create draft"}</h2>
            <button
              className="ws-button ws-small"
              onClick={() => setShow(false)}
            >
              Close ×
            </button>
          </div>
          <form className="ws-form" onSubmit={save}>
            <div className="ws-form-grid">
              <label>
                Lead
                <select
                  required
                  disabled={!!edit || !leads}
                  value={lead}
                  onChange={(e) => setLead(e.target.value)}
                >
                  <option value="">{leads?"Select a lead":"Loading leads…"}</option>
                  {edit&&<option value={lead}>{drafts?.find(d=>d.id===edit)?.name||"Selected lead"}</option>}
                  {(leads||[]).filter(l=>!edit||String(l.id)!==lead).map((l) => (
                    <option key={l.id} value={l.id}>
                      {display(l)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Channel
                <select
                  disabled={!!edit}
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                >
                  {["email", "whatsapp", "linkedin"].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Subject
              <input
                required={channel === "email"}
                maxLength={150}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label>
              Message
              <textarea
                required
                maxLength={1500}
                rows={7}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            </label>
            <button className="ws-button ws-primary" disabled={busy || (!edit && !leads)}>
              {busy ? "Saving…" : "Save draft"}
            </button>
          </form>
          <Link className="ws-link" href="/assistant">
            ✦ Ask AI to write a draft instead
          </Link>
        </section>
      )}
      <div className="ws-toolbar">
        <select
          aria-label="Outreach status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">All messages</option>
          <option value="draft">Drafts</option>
          <option value="sent">Marked sent</option>
        </select>
        <Link className="ws-button" href="/assistant">
          ✦ Write with AI
        </Link>
      </div>
      {!items ? (
        <Loading />
      ) : items.length ? (
        <div className="ws-draft-grid">
          {items.map((d) => {
            const email =
              d.email && /^[^\s@?&,;]+@[^\s@?&,;]+\.[^\s@?&,;]+$/.test(d.email)
                ? d.email
                : null;
            return (
              <article className="ws-card ws-draft" key={d.id}>
                <div className="ws-card-heading">
                  <div>
                    <h3>{display(d)}</h3>
                    <small>
                      {d.channel} · {date(d.created_at)}
                    </small>
                  </div>
                  <span
                    className={
                      "ws-stage ws-stage-" +
                      (d.status === "sent" ? "won" : "new")
                    }
                  >
                    {d.status === "sent"
                      ? d.sent_manually
                        ? "Marked sent"
                        : "Legacy simulated"
                      : "Draft"}
                  </span>
                </div>
                {d.campaign_id&&<Link className="ws-link" href={"/campaigns?id="+d.campaign_id}>Campaign: {d.campaign_name} ↗</Link>}
                <h4>{d.subject || "Message"}</h4>
                <p className="ws-draft-body">{d.body}</p>
                <div className="ws-row-actions">
                  <button
                    className="ws-button ws-small"
                    onClick={() => copy(d)}
                  >
                    Copy
                  </button>
                  {d.status === "draft" && (
                    <>
                      <button
                        className="ws-button ws-small"
                        onClick={() => start(d)}
                      >
                        Edit
                      </button>
                      <Link className="ws-button ws-small" href={"/assistant?draft="+d.id}>✦ Improve with AI</Link>
                      {d.channel === "email" &&
                        email &&
                        d.source !== "demo" && d.campaign_sendable !== false && (
                          <a
                            className="ws-button ws-small ws-primary"
                            href={
                              "mailto:" +
                              encodeURIComponent(email) +
                              "?subject=" +
                              encodeURIComponent(d.subject || "") +
                              "&body=" +
                              encodeURIComponent(d.body)
                            }
                          >
                            Open email ↗
                          </a>
                        )}
                      <button
                        className="ws-button ws-small"
                        disabled={d.campaign_sendable === false}
                        onClick={() => mark(d.id)}
                      >
                        Mark sent
                      </button>
                      <button
                        className="ws-button ws-small ws-danger"
                        onClick={() => del(d.id)}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
                {d.status==="draft"&&d.campaign_task_id&&d.campaign_sendable===false&&<small className="ws-muted">Campaign step is paused or closed. Resume the campaign or review the recipient before sending.</small>}
                {d.status === "draft" && d.channel === "email" && !email && (
                  <small className="ws-muted">
                    No verified email listed. Update the lead or copy the draft.
                  </small>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <section className="ws-card">
          <Empty
            title="No outreach messages"
            description="Draft a message for a lead or ask Outrivo to create personalized outreach."
            action={
              <Link className="ws-button ws-primary" href="/assistant">
                Ask Outrivo
              </Link>
            }
          />
        </section>
      )}
    </>
  );
}
export default function Page() {
  return (
    <>
      <Outreach />
    </>
  );
}
