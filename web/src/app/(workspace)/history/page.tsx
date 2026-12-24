"use client";
import { DeleteChat } from "@/components/delete-chat";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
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
        subtitle="Your private chats in this workspace."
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
            <div className="chat-history-row" key={t.thread_id}>
            <Link
              href={"/assistant?thread=" + encodeURIComponent(t.thread_id)}
              className="ws-action"
            >
              <span>◷</span>
              <div>
                <b>{t.title}</b>
                <small>{date(t.updated_at)}</small>
              </div>
              →
            </Link>
            <DeleteChat id={t.thread_id} title={t.title} onDeleted={()=>setThreads(old=>old?.filter(row=>row.thread_id!==t.thread_id)??null)}/>
            </div>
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
    <>
      <History />
    </>
  );
}
