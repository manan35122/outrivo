"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Workspace,
  PageHeading,
  Notice,
  useAccount,
} from "@/components/workspace";
import { api, type Thread, type Turn } from "@/lib/api";
type Message = { role: "user" | "assistant"; content: string };
const suggestions = [
  "Find 3 dental clinics in Lahore",
  "I run a digital marketing agency targeting local businesses.",
  "Show my sales pipeline",
  "Draft an outreach email for my latest lead",
];
function Chat() {
  const user = useAccount();
  const router = useRouter();
  const [id, setId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [threadList, setThreadList] = useState<Thread[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  function refresh() {
    api<{ threads: Thread[] }>("threads")
      .then((d) => setThreadList(d.threads))
      .catch(() => {});
  }
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const existing = new URLSearchParams(location.search).get("thread");
      const tid = existing || "thread_" + crypto.randomUUID();
      setId(tid);
      if (existing) {
        api<{ turns: Turn[] }>("threads/" + encodeURIComponent(tid))
          .then((d) => {
            if (active)
              setMessages(
                d.turns.flatMap((t) => [
                  { role: "user" as const, content: t.message },
                  { role: "assistant" as const, content: t.reply },
                ]),
              );
          })
          .catch((e) => active && setError(e.message))
          .finally(() => active && setReady(true));
      } else setReady(true);
      refresh();
    });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);
  function newChat() {
    if (busy) return;
    setId("thread_" + crypto.randomUUID());
    setMessages([]);
    setError("");
    setInput("");
    router.replace("/assistant");
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    const message = input.trim();
    if (!message || busy || !ready) return;
    setBusy(true);
    setError("");
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: message }]);
    try {
      const d = await api<{ reply: string; error?: string; blocked?: string }>(
        "chat",
        "POST",
        { user_id: user.id, thread_id: id, message },
      );
      if (d.error) throw new Error(d.reply || "The agent could not respond.");
      setMessages((prev) => [...prev, { role: "assistant", content: d.reply }]);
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
      setInput(message);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="AI Assistant"
        subtitle="Research leads, create drafts, and manage your pipeline with conversation."
        action={
          <button
            className="ws-button ws-primary"
            onClick={newChat}
            disabled={busy}
          >
            ＋ New chat
          </button>
        }
      />
      <div className="ws-chat-layout">
        <section className="ws-card ws-chat">
          <div className="ws-chat-head">
            <span className="ws-stat-icon">✦</span>
            <div>
              <strong>Outrivo</strong>
              <small>AI sales assistant · manual sending</small>
            </div>
            <Link className="ws-link" href="/history">
              History
            </Link>
          </div>
          <div className="ws-chat-messages">
            {!messages.length && (
              <div className="ws-chat-welcome">
                <span className="ws-big-icon">✦</span>
                <h2>What would you like to work on?</h2>
                <p>
                  Find public business listings, organize your CRM, or prepare a
                  personalized message.
                </p>
                <div className="ws-suggestions">
                  {suggestions.map((s) => (
                    <button key={s} onClick={() => setInput(s)}>
                      {s} ↗
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div className={"ws-message " + m.role} key={i}>
                <div className="ws-message-label">
                  {m.role === "user" ? "You" : "✦ Outrivo"}
                </div>
                <div className="ws-message-body">{m.content}</div>
              </div>
            ))}
            {busy && (
              <div className="ws-message assistant">
                <span className="ws-muted">Outrivo is working…</span>
              </div>
            )}
            <div ref={ref} />
          </div>
          <form className="ws-compose" onSubmit={send}>
            {error && <Notice error>{error}</Notice>}
            <textarea
              aria-label="Message"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={2000}
              placeholder="Ask Outrivo…"
              rows={3}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
            />
            <div>
              <small>
                AI can make mistakes. Verify business details before outreach.
              </small>
              <button
                className="ws-button ws-primary"
                disabled={busy || !ready || !input.trim()}
              >
                Send ↑
              </button>
            </div>
          </form>
        </section>
        <aside className="ws-card ws-thread-side">
          <h3>Recent conversations</h3>
          {threadList.length ? (
            threadList.slice(0, 8).map((t) => (
              <a
                key={t.thread_id}
                className="ws-thread-link"
                href={"/assistant?thread=" + encodeURIComponent(t.thread_id)}
              >
                {t.title}
              </a>
            ))
          ) : (
            <p className="ws-muted">Your chats will appear here.</p>
          )}
        </aside>
      </div>
    </>
  );
}
export default function Page() {
  return (
    <Workspace>
      <Chat />
    </Workspace>
  );
}
