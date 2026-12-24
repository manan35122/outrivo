"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Workspace,
  PageHeading,
  Notice,
  Empty,
  Loading,
  Stage,
  useAccount,
  useActiveTeam,
} from "@/components/workspace";
import { api, display, date, STAGES, type Lead } from "@/lib/api";
type Summary = {
  total: number;
  drafts: number;
  sent: number;
  stages: Record<string, number>;
  usage: { turns: number; tokens_in: number; tokens_out: number; cost: number };
  recent: Lead[];
};
function Dashboard() {
  const user = useAccount();
  const team=useActiveTeam();
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Summary>("dashboard")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <PageHeading
        title={team?team.name:"Welcome, " + user.name.split(" ")[0]}
        subtitle="Review your active pipeline, outreach and next steps."
        action={
          <Link href={team?"/teams":"/assistant"} className="ws-button ws-primary">
            {team?"Manage team":"✦ Start a conversation"}
          </Link>
        }
      />
      {!team&&!user.onboarding_complete && <section className="ws-card account-banner"><div><h2>Personalize your workspace</h2><p className="ws-muted">Tell Outrivo about your business, target customers and outreach preferences.</p></div><Link href="/onboarding" className="ws-button ws-primary">Set up your workspace →</Link></section>}
      {!user.email_verified && <section className="ws-card account-banner"><div><h2>Verify your email</h2><p className="ws-muted">Protect access to your account and enable password recovery when email delivery is available.</p></div><Link href="/settings" className="ws-button">Account settings →</Link></section>}
      {error ? (
        <Notice error>{error}</Notice>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="ws-stat-grid">
            {[
              ["Total leads", data.total, "◎"],
              ["Outreach drafts", data.drafts, "↗"],
              ["Marked sent", data.sent, "✓"],
              ["Won leads", data.stages.won || 0, "★"],
            ].map(([label, n, icon]) => (
              <div className="ws-card ws-stat" key={label}>
                <span className="ws-stat-icon">{icon}</span>
                <small>{label}</small>
                <strong>{Number(n).toLocaleString()}</strong>
              </div>
            ))}
          </div>
          <section className="ws-card camp-plan-footer"><div><h2>Today’s action plan</h2><p className="ws-muted">{team?"Review shared follow-ups and campaign tasks.":"Review due follow-ups, prioritize work with AI and track your campaign tasks."}</p></div><div className="ws-row-actions"><Link className="ws-button" href="/campaigns">Campaigns</Link><Link className="ws-button ws-primary" href="/today">Open today →</Link></div></section>
          <div className="ws-two">
            <section className="ws-card">
              <div className="ws-card-heading">
                <h2>Sales pipeline</h2>
                <Link href="/leads" className="ws-link">
                  View leads →
                </Link>
              </div>
              {STAGES.map((s) => (
                <div className="ws-pipeline-row" key={s}>
                  <Stage value={s} />
                  <div className="ws-track">
                    <div
                      style={{
                        width: data.total
                          ? ((data.stages[s] || 0) / data.total) * 100 + "%"
                          : "0%",
                      }}
                    />
                  </div>
                  <strong>{data.stages[s] || 0}</strong>
                </div>
              ))}
            </section>
            <section className="ws-card">
              <div className="ws-card-heading">
                <h2>Quick actions</h2>
              </div>
              <Link className="ws-action" href="/leads?discover=1">
                <span>◎</span>
                <div>
                  <b>Discover businesses</b>
                  <small>Search public map listings</small>
                </div>
                →
              </Link>
              <Link className="ws-action" href="/leads">
                <span>＋</span>
                <div>
                  <b>Add or import leads</b>
                  <small>Manage and organize contacts</small>
                </div>
                →
              </Link>
              <Link className="ws-action" href="/outreach">
                <span>↗</span>
                <div>
                  <b>Review drafts</b>
                  <small>Edit and send in your own email app</small>
                </div>
                →
              </Link>
            </section>
          </div>
          <section className="ws-card">
            <div className="ws-card-heading">
              <h2>Recently updated leads</h2>
              <Link className="ws-link" href="/leads">
                All leads →
              </Link>
            </div>
            {data.recent.length ? (
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Business</th>
                      <th>City</th>
                      <th>Stage</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <strong>{display(l)}</strong>
                        </td>
                        <td>{l.city || "—"}</td>
                        <td>
                          <Stage value={l.stage} />
                        </td>
                        <td>{l.updated_at ? date(l.updated_at) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title="Your pipeline is ready"
                description="Find your first businesses or import a contact list."
                action={
                  <Link className="ws-button ws-primary" href="/leads">
                    Add leads
                  </Link>
                }
              />
            )}
          </section>
        </>
      )}
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <Dashboard />
    </Workspace>
  );
}
