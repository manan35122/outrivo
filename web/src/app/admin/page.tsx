"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  Empty,
  useAccount,
} from "@/components/workspace";
import { api } from "@/lib/api";

type DayUsage = {
  date: string;
  turns: number;
  tokens_in: number;
  tokens_out: number;
};
type ModelUsage = { provider: string; model: string; calls: number };
type Usage = {
  usage: { turns: number; tokens_in: number; tokens_out: number; cost: number };
  daily_usage?: DayUsage[];
  models?: ModelUsage[];
};
type OwnerUsage = { stats: Record<string, number>; models: ModelUsage[] };
const number = (value: number) => Number(value).toLocaleString();
const formatDay = (value: string, weekday = false) =>
  new Intl.DateTimeFormat("en", {
    ...(weekday ? { weekday: "short" as const } : {}),
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(value + "T00:00:00Z"));
const total = (day: DayUsage) => Number(day.tokens_in) + Number(day.tokens_out);

function TokenChart({ days }: { days: DayUsage[] }) {
  const [range, setRange] = useState<7 | 30>(7);
  const [selected, setSelected] = useState<string | null>(null);
  const visible = days.slice(-range);
  const active = visible.find((d) => d.date === selected) ?? visible.at(-1);
  const input = visible.reduce((n, d) => n + Number(d.tokens_in), 0);
  const output = visible.reduce((n, d) => n + Number(d.tokens_out), 0);
  const turns = visible.reduce((n, d) => n + Number(d.turns), 0);
  const peak = Math.max(0, ...visible.map(total));
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
  const step = Math.max(1, Math.ceil(peak / 4 / magnitude) * magnitude);
  const scale = step * 4;
  const tickFormat = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  function changeRange(next: 7 | 30) {
    setRange(next);
    setSelected(null);
  }
  return (
    <section className="ws-card ws-usage-chart">
      <div className="ws-card-heading">
        <div>
          <h2>Token usage</h2>
          <small>Daily activity · UTC</small>
        </div>
        <div className="ws-chart-range" role="group" aria-label="Chart period">
          <button className={range === 7 ? "active" : ""} aria-pressed={range === 7} onClick={() => changeRange(7)}>7 days</button>
          <button className={range === 30 ? "active" : ""} aria-pressed={range === 30} onClick={() => changeRange(30)}>30 days</button>
        </div>
      </div>
      {!days.length ? (
        <Empty title="Usage history unavailable" description="Refresh the page to try again." />
      ) : (
        <>
          <div className="ws-chart-summary">
            <div>
              <small>Tokens in this period</small>
              <strong>{number(input + output)}</strong>
            </div>
            <div>
              <small>Recorded chat turns</small>
              <strong>{number(turns)}</strong>
            </div>
            <div className="ws-chart-legend">
              <span><i className="ws-chart-input" /> Input tokens</span>
              <span><i className="ws-chart-output" /> Output tokens</span>
            </div>
          </div>
          <div className="ws-chart-scroll">
            <div className="ws-chart-plot" style={{ minWidth: range === 30 ? 680 : 0 }}>
              <div className="ws-chart-axis" aria-hidden="true">
                {[4, 3, 2, 1, 0].map((n) => <span key={n}>{tickFormat.format(n * step)}</span>)}
              </div>
              <div className="ws-chart-body">
                <div className="ws-chart-grid" aria-hidden="true">
                  {[0, 1, 2, 3, 4].map((n) => <i key={n} />)}
                </div>
                <div className="ws-chart-columns" style={{ gridTemplateColumns: `repeat(${visible.length}, minmax(0, 1fr))` }}>
                  {visible.map((day, i) => {
                    const chosen = active?.date === day.date;
                    return (
                      <button
                        type="button"
                        className={"ws-chart-day" + (chosen ? " selected" : "")}
                        key={day.date}
                        title={`${formatDay(day.date, true)}: ${number(total(day))} tokens`}
                        aria-label={`${formatDay(day.date, true)}: ${number(day.tokens_in)} input tokens, ${number(day.tokens_out)} output tokens, ${number(day.turns)} recorded turns`}
                        aria-pressed={chosen}
                        onClick={() => setSelected(day.date)}
                      >
                        <span className="ws-chart-bar" aria-hidden="true">
                          <span className="ws-chart-output" style={{ height: `${Number(day.tokens_out) / scale * 100}%` }} />
                          <span className="ws-chart-input" style={{ height: `${Number(day.tokens_in) / scale * 100}%` }} />
                          {total(day) === 0 && <span className="ws-chart-zero" />}
                        </span>
                        <span className="ws-chart-label" aria-hidden="true">{range === 7 || i % 5 === 0 || i === visible.length - 1 ? formatDay(day.date) : ""}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
          {active && (
            <div className="ws-chart-detail" aria-live="polite">
              <strong>{formatDay(active.date, true)}</strong>
              <span>{number(active.tokens_in)} input</span>
              <span>{number(active.tokens_out)} output</span>
              <span>{number(active.turns)} turns</span>
              <span>{number(total(active))} total tokens</span>
            </div>
          )}
          {peak === 0 && <p className="ws-muted">No token usage in this period. Start an AI conversation to see your activity here.</p>}
        </>
      )}
    </section>
  );
}

function UsagePage() {
  const account = useAccount();
  const [owner, setOwner] = useState<OwnerUsage | null>(null);
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState("");
  const [ownerError, setOwnerError] = useState("");
  useEffect(() => {
    api<Usage>("dashboard").then(setData).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (account.is_admin)
      api<OwnerUsage>("admin/overview").then(setOwner).catch((e) => setOwnerError(e.message));
  }, [account.is_admin]);
  return (
    <>
      <PageHeading
        title="Usage"
        subtitle="Track your workspace’s AI activity, tokens and estimated cost."
        action={account.is_admin?<Link href="/owner" className="ws-button ws-primary">Platform admin →</Link>:undefined}
      />
      {error ? (
        <Notice error>{error}</Notice>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <section>
            <p className="ws-usage-period">All-time workspace usage</p>
            <div className="ws-stat-grid">
              {[
                ["Chat turns", number(data.usage.turns)],
                ["Input tokens", number(data.usage.tokens_in)],
                ["Output tokens", number(data.usage.tokens_out)],
                ["Estimated cost", "$" + Number(data.usage.cost).toFixed(4)],
              ].map(([k, v]) => (
                <div className="ws-card ws-stat" key={k}>
                  <small>{k}</small>
                  <strong>{v}</strong>
                </div>
              ))}
            </div>
          </section>
          <TokenChart days={data.daily_usage ?? []} />
        </>
      )}
      {account.is_admin && (
        <>
          {ownerError ? <Notice error>{ownerError}</Notice> : !owner ? <Loading /> : (
            <>
              <section className="ws-card">
                <h2>Owner overview</h2>
                <p className="ws-muted">Aggregate authenticated workspace activity</p>
                <div className="ws-stat-grid">
                  {Object.entries(owner.stats).map(([key, value]) => (
                    <div className="ws-stat" key={key}>
                      <small>{key}</small>
                      <strong>{number(value)}</strong>
                    </div>
                  ))}
                </div>
              </section>
              <section className="ws-card">
                <h2>Models used</h2>
                <p className="ws-muted">Platform-wide model usage · administrators only</p>
                {owner.models.length ? (
                  <div className="ws-table-wrap">
                    <table className="ws-table">
                      <thead>
                        <tr><th>Provider</th><th>Model</th><th>Calls</th></tr>
                      </thead>
                      <tbody>
                        {owner.models.map((m) => (
                          <tr key={m.provider + m.model}>
                            <td>{m.provider}</td><td>{m.model}</td><td>{number(m.calls)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty title="No model calls yet" description="Model activity appears after users start chatting." />
                )}
              </section>
            </>
          )}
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
