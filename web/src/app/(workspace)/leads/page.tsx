"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  PageHeading,
  Notice,
  Loading,
  Empty,
} from "@/components/workspace";
import {
  api,
  display,
  safeUrl,
  STAGES,
  type Lead,
  type PublicLead,
} from "@/lib/api";
import { Pipeline, Fit, FollowUp, localToday } from "@/components/crm";
import { importRows, downloadCsv } from "@/lib/csv";
type Form = {
  name: string;
  company: string;
  industry: string;
  city: string;
  email: string;
  phone: string;
  website: string;
  notes: string;
  stage: string;
  follow_up_on: string;
};
const blank: Form = {
  name: "",
  company: "",
  industry: "",
  city: "",
  email: "",
  phone: "",
  website: "",
  notes: "",
  stage: "new",
  follow_up_on: "",
};
type Options = {
  cities: string[];
  categories: { id: string; label: string }[];
  attribution: string;
};
function Leads() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [total,setTotal] = useState(0);
  const [view,setView] = useState<"pipeline"|"table">("table");
  const [industry,setIndustry] = useState("");
  const [locationFilter,setLocationFilter] = useState("");
  const [source,setSource] = useState("");
  const [minScore,setMinScore] = useState("");
  const [due,setDue] = useState("");
  const [selection,setSelection] = useState<number[]>([]);
  const [bulkStage,setBulkStage] = useState("contacted");
  const [bulkDate,setBulkDate] = useState("");
  const [changing,setChanging] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"form" | "import" | "discover" | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [busy, setBusy] = useState(false);
  const [csv, setCsv] = useState<Record<string, string>[]>([]);
  const [options, setOptions] = useState<Options | null>(null);
  const [city, setCity] = useState("Islamabad");
  const [category, setCategory] = useState("dental");
  const [results, setResults] = useState<PublicLead[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [paging,setPaging]=useState(false);
  const request = useRef(0);
  async function refresh() {
    const version=++request.current;
    setPaging(true);
    try {
      const first = await api<{ leads: Lead[];total:number }>("leads");
      if(version!==request.current)return;
      let rows = first.leads;
      setLeads(rows);
      setTotal(first.total);
      // Load the current account in bounded pages to support global filtering and export.
      while (rows.length < first.total && rows.length < 2000) {
        const next = await api<{leads:Lead[];total:number}>("leads?offset="+rows.length);
        if(version!==request.current)return;
        if (!next.leads.length) break;
        rows=rows.concat(next.leads);
      }
      rows=Array.from(new Map(rows.map(l=>[l.id,l])).values());
      setLeads(rows);
      setTotal(first.total);
      setSelection(old=>old.filter(id=>rows.some(l=>l.id===id)));
    } catch (e) {
      if(version===request.current)setError((e as Error).message);
    } finally { if(version===request.current)setPaging(false); }
  }
  useEffect(() => {
    queueMicrotask(() => {
      refresh();
      if (new URLSearchParams(location.search).has("discover"))
        setMode("discover");
    });
    return ()=>{request.current++;};
  }, []);
  useEffect(()=>{
    if(mode!=="discover"||options)return;
    let active=true;
    api<Options>("discovery/options").then(d=>{if(active)setOptions(d);}).catch(e=>{if(active)setError(e.message);});
    return()=>{active=false;};
  },[mode,options]);
  const visible = useMemo(
    () =>
      leads?.filter(
        (l) =>
          (filter === "all" || l.stage === filter) &&
          (!industry || l.industry === industry) &&
          (!locationFilter || l.city === locationFilter) &&
          (!source || (l.source||"manual") === source) &&
          (!minScore || (l.fit_score != null && l.fit_score >= Number(minScore))) &&
          (!due || (due==="none" ? !l.follow_up_on : l.stage!=="won" && l.stage!=="lost" && !!l.follow_up_on &&
          (due==="overdue" ? l.follow_up_on < localToday() : due==="today" ? l.follow_up_on === localToday() : l.follow_up_on > localToday()))) &&
          [l.name, l.company, l.industry, l.city, l.email].some((v) =>
            (v || "").toLowerCase().includes(query.toLowerCase()),
          ),
      ),
    [leads, filter, query, industry, locationFilter, source, minScore, due],
  );
  function openForm(lead?: Lead) {
    setError("");
    setEdit(lead?.id ?? null);
    setForm(
      lead
        ? {
            name: lead.name,
            company: lead.company || "",
            industry: lead.industry || "",
            city: lead.city || "",
            email: lead.email || "",
            phone: lead.phone || "",
            website: lead.website || "",
            notes: lead.notes || "",
            stage: lead.stage,
            follow_up_on: lead.follow_up_on || "",
          }
        : blank,
    );
    setMode("form");
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = Object.fromEntries(
        Object.entries(form).map(([k, v]) => [k, v.trim() || null]),
      );
      await api(
        edit ? "leads/" + edit : "leads",
        edit ? "PATCH" : "POST",
        data,
      );
      setMode(null);
      setInfo(edit ? "Lead updated." : "Lead added.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function stage(id: number, value: string) {
    if(changing) return;
    setChanging(true);
    setError("");
    try {
      await api("leads/" + id, "PATCH", { stage: value });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {setChanging(false);}
  }
  async function remove(id: number) {
    if (!window.confirm("Delete this lead and its associated outreach drafts?"))
      return;
    setError("");
    try {
      await api("leads/" + id, "DELETE", {});
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function readFile(file?: File) {
    setError("");
    setCsv([]);
    if (!file) return;
    try {
      if (file.size > 500000) throw new Error("CSV must be under 500 KB.");
      setCsv(importRows(await file.text()));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function importCsv() {
    setBusy(true);
    setError("");
    try {
      const d = await api<{ inserted: number; skipped: number }>(
        "leads/import",
        "POST",
        { leads: csv },
      );
      setInfo(
        `Imported ${d.inserted} leads; ${d.skipped} duplicates or empty rows skipped.`,
      );
      setCsv([]);
      setMode(null);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function discover(e: FormEvent) {
    e.preventDefault();
    setError("");
    setResults(null);
    setSelected([]);
    setBusy(true);
    try {
      const d = await api<{ leads: PublicLead[] }>(
        "discovery?city=" +
          encodeURIComponent(city) +
          "&category=" +
          encodeURIComponent(category),
      );
      setResults(d.leads);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function savePublic() {
    setBusy(true);
    setError("");
    try {
      const d = await api<{ leads: Lead[] }>("discovery/save", "POST", {
        city,
        category,
        source_refs: selected,
      });
      setInfo(`${d.leads.length} listings saved or already in your pipeline.`);
      setMode(null);
      setSelected([]);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const toggle = (id:number) => setSelection(old=>old.includes(id)?old.filter(x=>x!==id):old.length<100?[...old,id]:old);
  async function bulk(action:"stage"|"follow_up"|"draft") {
    if(!selection.length||changing)return;
    setChanging(true);setError("");setInfo("");
    try {
      const d = await api<{affected:number;skipped:number}>("leads/bulk","POST",{
        ids:selection,action,...(action==="stage"?{stage:bulkStage}:action==="follow_up"?{follow_up_on:bulkDate||null}:{})
      });
      setInfo(action==="draft"?`Created ${d.affected} editable email drafts; ${d.skipped} existing drafts kept. Open Outreach to review.`:`Updated ${d.affected} leads; ${d.skipped} unchanged.`);
      setSelection([]);await refresh();
    }catch(e){setError((e as Error).message);}finally{setChanging(false);}
  }
  function exportLeads() {
    const header = [
      "name",
      "company",
      "industry",
      "city",
      "email",
      "phone",
      "website",
      "stage",
      "source",
      "source_ref",
      "notes",
      "follow_up_on",
      "fit_score",
      "score_kind",
    ] as const;
    downloadCsv("outrivo-leads.csv", [
      [...header],
      ...(selection.length?(leads||[]).filter(l=>selection.includes(l.id)):(visible||[])).map((l) => header.map((k) => l[k] == null ? "" : String(l[k]))),
    ]);
  }
  return (
    <>
      <PageHeading
        title="Leads"
        subtitle="Discover, import and manage your prospective customers."
        action={
          <button className="ws-button ws-primary" onClick={() => openForm()}>
            ＋ Add lead
          </button>
        }
      />
      <div className="ws-toolbar">
        <button
          className="ws-button"
          onClick={() => {
            setMode("discover");
            setError("");
          }}
        >
          ◎ Discover businesses
        </button>
        <button
          className="ws-button"
          onClick={() => {
            setMode("import");
            setError("");
            setCsv([]);
          }}
        >
          ↑ Import CSV
        </button>
        <button
          className="ws-button"
          disabled={paging || (!visible?.length && !selection.length)}
          onClick={exportLeads}
        >
          ↓ Export {selection.length ? "selected" : "filtered"}
        </button>
      </div>
      {error && <Notice error>{error}</Notice>}
      {info && <Notice>{info}</Notice>}
      {mode && (
        <section className="ws-card ws-editor">
          <div className="ws-card-heading">
            <h2>
              {mode === "form"
                ? edit
                  ? "Edit lead"
                  : "Add a lead"
                : mode === "import"
                  ? "Import CSV"
                  : "Discover public businesses"}
            </h2>
            <button
              className="ws-button ws-small"
              onClick={() => {
                setMode(null);
                setError("");
              }}
              disabled={busy}
            >
              Close ×
            </button>
          </div>
          {mode === "form" && (
            <form className="ws-form" onSubmit={save}>
              <div className="ws-form-grid">
                {(
                  [
                    "name",
                    "company",
                    "industry",
                    "city",
                    "email",
                    "phone",
                    "website",
                  ] as const
                ).map((k) => (
                  <label key={k}>
                    {k[0].toUpperCase() + k.slice(1)}
                    {k === "name" ? " *" : ""}
                    <input
                      required={k === "name"}
                      type={
                        k === "email"
                          ? "email"
                          : k === "website"
                            ? "url"
                            : "text"
                      }
                      value={form[k]}
                      onChange={(e) =>
                        setForm((f) => ({ ...f, [k]: e.target.value }))
                      }
                    />
                  </label>
                ))}
                <label>
                  Stage
                  <select
                    value={form.stage}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, stage: e.target.value }))
                    }
                  >
                    {STAGES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
                <label>Follow-up date<input type="date" value={form.follow_up_on} onChange={e=>setForm(f=>({...f,follow_up_on:e.target.value}))}/></label>
              </div>
              <label>
                Notes
                <textarea
                  value={form.notes}
                  rows={3}
                  maxLength={2000}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, notes: e.target.value }))
                  }
                />
              </label>
              <button className="ws-button ws-primary" disabled={busy}>
                {busy ? "Saving…" : "Save lead"}
              </button>
            </form>
          )}
          {mode === "import" && (
            <div className="ws-form">
              <p>
                Upload up to 100 contacts. Include a <b>name</b> or{" "}
                <b>company</b> column. Other fields are optional.
              </p>
              <button
                className="ws-button"
                onClick={() =>
                  downloadCsv("lead-template.csv", [
                    [
                      "name",
                      "company",
                      "industry",
                      "city",
                      "email",
                      "phone",
                      "website",
                      "notes",
                    ],
                  ])
                }
              >
                Download CSV template
              </button>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => readFile(e.target.files?.[0])}
              />
              {csv.length > 0 && (
                <>
                  <p>{csv.length} rows ready. Preview:</p>
                  <ul className="ws-preview">
                    {csv.slice(0, 5).map((r, i) => (
                      <li key={i}>
                        {r.company || r.name} · {r.city || "City not supplied"}
                      </li>
                    ))}
                  </ul>
                  <button
                    className="ws-button ws-primary"
                    onClick={importCsv}
                    disabled={busy}
                  >
                    {busy ? "Importing…" : "Import " + csv.length + " leads"}
                  </button>
                </>
              )}
            </div>
          )}
          {mode === "discover" && (
            <>
              <p className="ws-muted">
                Search a small selection of public OpenStreetMap business
                listings in Pakistan. Contacts may be missing or outdated;
                verify before outreach.
              </p>
              <form className="ws-toolbar" onSubmit={discover}>
                <label>
                  City
                  <select
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      setResults(null);
                      setSelected([]);
                    }}
                  >
                    {(options?.cities || ["Islamabad"]).map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Category
                  <select
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setResults(null);
                      setSelected([]);
                    }}
                  >
                    {(
                      options?.categories || [
                        { id: "dental", label: "Dental clinics" },
                      ]
                    ).map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="ws-button ws-primary"
                  disabled={busy || !options}
                >
                  {busy ? "Searching…" : "Search public listings"}
                </button>
              </form>
              {results && (
                <>
                  {results.length ? (
                    <>
                      <div className="ws-discovery-results">
                        {results.map((l) => (
                          <label
                            className="ws-discovery-row"
                            key={l.source_ref}
                          >
                            <input
                              type="checkbox"
                              checked={selected.includes(l.source_ref)}
                              onChange={(e) =>
                                setSelected((prev) =>
                                  e.target.checked
                                    ? [...prev, l.source_ref]
                                    : prev.filter((x) => x !== l.source_ref),
                                )
                              }
                            />
                            <div>
                              <strong>{l.name}</strong>
                              <small>
                                {l.city} · {l.industry} ·{" "}
                                {l.email ||
                                  l.phone ||
                                  "No public contact listed"}
                              </small>
                              <a
                                href={l.source_ref}
                                target="_blank"
                                rel="noreferrer"
                                className="ws-link"
                              >
                                View map source ↗
                              </a>
                            </div>
                          </label>
                        ))}
                      </div>
                      <button
                        className="ws-button ws-primary"
                        disabled={busy || !selected.length}
                        onClick={savePublic}
                      >
                        Save {selected.length} selected
                      </button>
                    </>
                  ) : (
                    <Empty
                      title="No public listings found"
                      description="Try another category or add verified leads manually."
                    />
                  )}
                </>
              )}
              <small>
                <a
                  className="ws-link"
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                >
                  © OpenStreetMap contributors · ODbL
                </a>
              </small>
            </>
          )}
        </section>
      )}
      <section className="ws-card crm-workspace">
        <div className="crm-head">
          <div><h2>Sales pipeline</h2><p className="ws-muted">{visible?.length ?? 0} matching · {total} total leads</p></div>
          <div className="crm-switch" aria-label="Lead view">
            <button aria-pressed={view==="pipeline"} onClick={()=>setView("pipeline")}>Board</button>
            <button aria-pressed={view==="table"} onClick={()=>setView("table")}>List</button>
          </div>
        </div>
        <div className="crm-filters">
          <input aria-label="Search leads" placeholder="Search leads…" value={query} onChange={e=>setQuery(e.target.value)}/>
          <select aria-label="Stage" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All stages</option>{STAGES.map(s=><option key={s}>{s}</option>)}</select>
          <details className="crm-more-filters" onKeyDown={e=>{if(e.key==="Escape"){e.currentTarget.open=false;e.currentTarget.querySelector("summary")?.focus();}}} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))e.currentTarget.open=false;}}><summary className="ws-button">More filters{[industry,locationFilter,source,minScore,due].filter(Boolean).length>0?" · "+[industry,locationFilter,source,minScore,due].filter(Boolean).length:""} <span aria-hidden="true">⌄</span></summary><div className="crm-extra-fields">
          {([["Industry",industry,setIndustry,"industry"],["Location",locationFilter,setLocationFilter,"city"],["Source",source,setSource,"source"]] as const).map(([label,value,set,key])=><select key={key} aria-label={label} value={value} onChange={e=>set(e.target.value)}><option value="">{label==="Industry"?"All industries":"All "+label.toLowerCase()+"s"}</option>{[...new Set((leads||[]).map(l=>l[key]||(key==="source"?"manual":"")).filter(Boolean))].sort().map(v=><option key={v} value={v!}>{v}</option>)}</select>)}
          <select aria-label="Minimum fit score" value={minScore} onChange={e=>setMinScore(e.target.value)}><option value="">Any fit score</option><option value="40">40+ fit</option><option value="60">60+ fit</option><option value="80">80+ fit</option></select>
          <select aria-label="Follow-up filter" value={due} onChange={e=>setDue(e.target.value)}><option value="">Any follow-up</option><option value="overdue">Overdue</option><option value="today">Due today</option><option value="upcoming">Upcoming</option><option value="none">Not scheduled</option></select>
          <button className="ws-button ws-small" onClick={()=>{setQuery("");setFilter("all");setIndustry("");setLocationFilter("");setSource("");setMinScore("");setDue("");}}>Reset</button></div></details>
        </div>
        {paging&&leads&&total>leads.length?<p className="ws-muted" role="status">Loading additional leads… showing {leads.length} of {total} so far.</p>:leads && total>leads.length && <p className="ws-muted">Showing the first {leads.length} of {total} leads; filters and exports apply to loaded leads.</p>}
        <div className="crm-selection">
          <label><input type="checkbox" checked={!!visible?.length && visible.every(l=>selection.includes(l.id))} onChange={e=>setSelection(e.target.checked?(visible||[]).slice(0,100).map(l=>l.id):[])}/> Select up to 100</label>
          {selection.length>0 && <><strong>{selection.length} selected</strong><button className="ws-button ws-small" onClick={()=>setSelection([])}>Clear</button></>}
        </div>
        {selection.length>0 && <div className="crm-bulk">
          <div><select aria-label="Bulk stage" value={bulkStage} onChange={e=>setBulkStage(e.target.value)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select><button disabled={changing} className="ws-button ws-small" onClick={()=>bulk("stage")}>Move selected</button></div>
          <div><input type="date" aria-label="Bulk follow-up date" value={bulkDate} onChange={e=>setBulkDate(e.target.value)}/><button disabled={changing} className="ws-button ws-small" onClick={()=>bulk("follow_up")}>{bulkDate?"Schedule":"Clear dates"}</button></div>
          <button disabled={changing} className="ws-button ws-primary ws-small" onClick={()=>bulk("draft")}>Create email drafts</button>
          <button className="ws-button ws-small" onClick={exportLeads}>Export selected</button>
        </div>}
        {!visible ? <Loading/> : !visible.length ? <Empty title="No matching leads" description="Change the filters or discover and add businesses." action={<button className="ws-button ws-primary" onClick={()=>openForm()}>Add a lead</button>}/> : view==="pipeline"? <Pipeline leads={visible} selected={selection} toggle={toggle} move={stage} disabled={changing}/>:(
          <div className="ws-table-wrap"><table className="ws-table crm-table">
            <thead><tr><th aria-label="Select lead"/><th>Business</th><th>Fit</th><th>Contact</th><th>Stage</th><th>Follow-up</th><th>Source</th><th>Actions</th></tr></thead>
            <tbody>{visible.map(l=><tr key={l.id}>
              <td><input type="checkbox" aria-label={"Select "+display(l)} checked={selection.includes(l.id)} onChange={()=>toggle(l.id)}/></td>
              <td><Link className="crm-lead-link" href={"/leads/"+l.id}>{display(l)}</Link><small>{l.industry||"—"} · {l.city||"—"}</small></td>
              <td><Fit lead={l}/></td><td>{l.email||"—"}<small>{l.phone||""}</small></td>
              <td><select disabled={changing} aria-label={"Stage for "+l.name} value={l.stage} onChange={e=>stage(l.id,e.target.value)}>{STAGES.map(s=><option key={s}>{s}</option>)}</select></td>
              <td><FollowUp lead={l}/></td>
              <td>{safeUrl(l.source_ref)?<a className="ws-link" href={safeUrl(l.source_ref)!} target="_blank" rel="noreferrer">Map ↗</a>:l.source==="demo"?"Demo / fictional":l.source||"Manual"}</td>
              <td><div className="ws-row-actions"><button className="ws-button ws-small" onClick={()=>openForm(l)}>Edit</button><Link className="ws-button ws-small" href={"/outreach?lead="+l.id}>Draft</Link><button className="ws-button ws-small ws-danger" onClick={()=>remove(l.id)}>Delete</button></div></td>
            </tr>)}</tbody></table></div>
        )}
      </section>
    </>
  );
}
export default function Page() {
  return (
    <>
      <Leads />
    </>
  );
}
