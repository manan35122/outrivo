"use client";
import { useEffect, useState } from "react";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  Empty,
  useAccount,
} from "@/components/workspace";
import { api } from "@/lib/api";
type Usage = {
  usage: { turns: number; tokens_in: number; tokens_out: number; cost: number };
  models: { provider: string; model: string; calls: number }[];
};
function UsagePage() {
  const account = useAccount();
  const [owner, setOwner] = useState<{
    stats: Record<string, number>;
    models: Usage["models"];
  } | null>(null);
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Usage>("dashboard")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (account.is_admin)
      api<{ stats: Record<string, number>; models: Usage["models"] }>(
        "admin/overview",
      )
        .then(setOwner)
        .catch((e) => setError(e.message));
  }, [account.is_admin]);
  return (
    <>
      <PageHeading
        title="Model usage"
        subtitle="Your workspace’s actual token usage and estimated model cost."
      />
      {owner && (
        <section className="ws-card">
          <h2>Owner overview</h2>
          <p className="ws-muted">Aggregate authenticated workspace activity</p>
          <div className="ws-stat-grid">
            {Object.entries(owner.stats).map(([key, value]) => (
              <div className="ws-stat" key={key}>
                <small>{key}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      {error ? (
        <Notice error>{error}</Notice>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <div className="ws-stat-grid">
            {[
              ["Chat turns", Number(data.usage.turns).toLocaleString()],
              ["Input tokens", Number(data.usage.tokens_in).toLocaleString()],
              ["Output tokens", Number(data.usage.tokens_out).toLocaleString()],
              ["Estimated cost", "$" + Number(data.usage.cost).toFixed(4)],
            ].map(([k, v]) => (
              <div className="ws-card ws-stat" key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <section className="ws-card">
            <h2>Models used</h2>
            {data.models.length ? (
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Provider</th>
                      <th>Model</th>
                      <th>Calls</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.models.map((m) => (
                      <tr key={m.provider + m.model}>
                        <td>{m.provider}</td>
                        <td>{m.model}</td>
                        <td>{m.calls}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty
                title="No model calls yet"
                description="Start a chat to see your model usage."
              />
            )}
            <p className="ws-muted">
              Free-tier model estimates are $0; provider quotas and rates may
              change. Other users’ data is never displayed here.
            </p>
          </section>
        </>
      )}
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <UsagePage />
    </Workspace>
  );
}
