"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Workspace,
  PageHeading,
  Notice,
  Loading,
  Empty,
} from "@/components/workspace";
import { api, date, type Thread } from "@/lib/api";
function History() {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    api<{ threads: Thread[] }>("threads")
      .then((d) => setThreads(d.threads))
      .catch((e) => setError(e.message));
  }, []);
  const items = threads?.filter((t) =>
    t.title.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <>
      <PageHeading
        title="Conversation history"
        subtitle="Pick up where you left off, on any device."
        action={
          <Link href="/assistant" className="ws-button ws-primary">
            ＋ New chat
          </Link>
        }
      />
      <section className="ws-card">
        <input
          className="ws-input"
          aria-label="Search conversations"
          placeholder="Search conversations…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {error ? (
          <Notice error>{error}</Notice>
        ) : !items ? (
          <Loading />
        ) : items.length ? (
          items.map((t) => (
            <Link
              href={"/assistant?thread=" + encodeURIComponent(t.thread_id)}
              className="ws-action"
              key={t.thread_id}
            >
              <span>◷</span>
              <div>
                <b>{t.title}</b>
                <small>{date(t.updated_at)}</small>
              </div>
              →
            </Link>
          ))
        ) : (
          <Empty
            title="No conversations found"
            description="Your completed assistant conversations appear here."
          />
        )}
      </section>
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <History />
    </Workspace>
  );
}
