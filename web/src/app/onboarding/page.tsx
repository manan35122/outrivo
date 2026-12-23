"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Workspace, PageHeading, Loading, Notice } from "@/components/workspace";
import { api } from "@/lib/api";
const fields = [
  { key: "business", label: "Your business", placeholder: "e.g. Pixel Studio, a digital marketing agency", required: true },
  { key: "offer", label: "What do you offer?", placeholder: "e.g. Website design and SEO for local businesses", required: true },
  { key: "target_market", label: "Ideal customers", placeholder: "e.g. Dental clinics and healthcare practices", required: true },
  { key: "location", label: "Target locations", placeholder: "e.g. Islamabad, Lahore", required: false },
  { key: "tone", label: "Writing tone", placeholder: "e.g. Professional, warm, concise", required: false },
  { key: "goals", label: "Sales goals", placeholder: "e.g. Book five discovery calls each month", required: false },
] as const;
function Onboarding() {
  const router = useRouter();
  const [facts, setFacts] = useState<Record<string, string> | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ facts: Record<string, string> }>("auth/onboarding").then(d => setFacts(d.facts)).catch(e => setError(e.message)); }, []);
  async function save(skip = false) {
    setBusy(true); setError("");
    try { await api("auth/onboarding", "POST", skip ? { skip: true } : Object.fromEntries(fields.map(f => [f.key, facts?.[f.key] || ""]))); router.replace("/dashboard"); router.refresh(); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  function next(e: FormEvent) {
    e.preventDefault();
    if (step < 2) setStep(step + 1);
    else void save();
  }
  const steps = ["Your business", "Your audience", "Your approach"];
  return <>
    <PageHeading title="Set up your workspace" subtitle="Tell Outrivo how you sell. Your assistant will remember these details across conversations."/>
    <section className="ws-card onboarding-card">
      <div className="onboarding-progress" aria-label={`Step ${step + 1} of 3`}>{steps.map((label, i) => <div className={i === step ? "current" : i < step ? "done" : ""} key={label}><span>{i < step ? "✓" : i + 1}</span><b>{label}</b></div>)}</div>
      {error && <Notice error>{error}</Notice>}
      {!facts ? <>{!error && <Loading/>}<button className="ws-button" disabled={busy} onClick={() => save(true)}>Skip for now</button></> :
        <form className="ws-form" onSubmit={next}>
          <h2>{["Let’s get to know your business", "Who should Outrivo help you reach?", "How should your assistant work?"][step]}</h2>
          <p className="ws-muted">{["These details personalize your outreach and research.", "Give the assistant a clear target for lead discovery.", "Choose a communication style and an optional sales goal."][step]}</p>
          {fields.slice(step * 2, step * 2 + 2).map(f => <label key={f.key}>{f.label}{!f.required && <small className="ws-muted"> (optional)</small>}<textarea rows={2} required={f.required} maxLength={200} value={facts[f.key] || ""} onChange={e => setFacts(prev => ({...prev, [f.key]: e.target.value}))} placeholder={f.placeholder}/></label>)}
          <small className="ws-muted">Do not enter passwords, API keys, or contact details. You can edit your profile in Settings.</small>
          <div className="onboarding-actions"><button type="button" className="ws-button" disabled={busy} onClick={() => step ? setStep(step - 1) : save(true)}>{step ? "Back" : "Skip for now"}</button><button className="ws-button ws-primary" disabled={busy}>{busy ? "Saving…" : step === 2 ? "Finish setup" : "Continue →"}</button></div>
        </form>}
    </section>
  </>;
}
export default function Page() { return <Workspace><Onboarding/></Workspace>; }
