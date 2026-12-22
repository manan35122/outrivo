"use client";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  Empty,
  Stage,
} from "@/components/workspace";
import {
  api,
  display,
  safeUrl,
  STAGES,
  type Lead,
  type PublicLead,
} from "@/lib/api";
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
};
type Options = {
  cities: string[];
  categories: { id: string; label: string }[];
  attribution: string;
};
function Leads() {
  const [leads, setLeads] = useState<Lead[] | null>(null);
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
  async function refresh() {
    try {
      const d = await api<{ leads: Lead[] }>("leads");
      setLeads(d.leads);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    queueMicrotask(() => {
      refresh();
      if (new URLSearchParams(location.search).has("discover"))
        setMode("discover");
      api<Options>("discovery/options")
        .then(setOptions)
        .catch((e) => setError(e.message));
    });
  }, []);
  const visible = useMemo(
    () =>
      leads?.filter(
        (l) =>
          (filter === "all" || l.stage === filter) &&
          [l.name, l.company, l.industry, l.city, l.email].some((v) =>
            (v || "").toLowerCase().includes(query.toLowerCase()),
          ),
      ),
    [leads, filter, query],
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
    setError("");
    try {
      await api("leads/" + id, "PATCH", { stage: value });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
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
    ] as const;
    downloadCsv("outrivo-leads.csv", [
      [...header],
      ...(visible || []).map((l) => header.map((k) => l[k])),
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
          disabled={!visible?.length}
          onClick={exportLeads}
        >
          ↓ Export CSV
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
      <section className="ws-card">
        <div className="ws-card-heading">
          <h2>
            Your pipeline{" "}
            <span className="ws-muted">({leads?.length || 0})</span>
          </h2>
          <div className="ws-toolbar ws-inline">
            <input
              aria-label="Search leads"
              placeholder="Search leads…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              aria-label="Stage filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All stages</option>
              {STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
        {!visible ? (
          <Loading />
        ) : visible.length ? (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Business</th>
                  <th>Contact</th>
                  <th>Source</th>
                  <th>Stage</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <strong>{display(l)}</strong>
                      <small>
                        {l.industry || "—"} · {l.city || "—"}
                      </small>
                      {safeUrl(l.website) && (
                        <a
                          className="ws-link"
                          href={safeUrl(l.website)!}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Website ↗
                        </a>
                      )}
                    </td>
                    <td>
                      {l.email || "—"}
                      <small>{l.phone || ""}</small>
                    </td>
                    <td>
                      {safeUrl(l.source_ref) ? (
                        <a
                          className="ws-link"
                          href={safeUrl(l.source_ref)!}
                          target="_blank"
                          rel="noreferrer"
                        >
                          OpenStreetMap ↗
                        </a>
                      ) : l.source === "demo" ? (
                        "Demo / fictional"
                      ) : (
                        l.source || "Manual"
                      )}
                    </td>
                    <td>
                      <select
                        aria-label={"Stage for " + l.name}
                        value={l.stage}
                        onChange={(e) => stage(l.id, e.target.value)}
                      >
                        {STAGES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                      <Stage value={l.stage} />
                    </td>
                    <td>
                      <div className="ws-row-actions">
                        <button
                          className="ws-button ws-small"
                          onClick={() => openForm(l)}
                        >
                          Edit
                        </button>
                        <Link
                          className="ws-button ws-small"
                          href={"/outreach?lead=" + l.id}
                        >
                          Draft
                        </Link>
                        <button
                          className="ws-button ws-small ws-danger"
                          onClick={() => remove(l.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No matching leads"
            description="Discover businesses, import a CSV, or add one manually."
            action={
              <button
                className="ws-button ws-primary"
                onClick={() => openForm()}
              >
                Add a lead
              </button>
            }
          />
        )}
      </section>
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <Leads />
    </Workspace>
  );
}
