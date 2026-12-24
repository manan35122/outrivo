export type User = {
  id: string;
  name: string;
  email: string;
  is_admin?: boolean;
  email_verified?: boolean;
  google_linked?: boolean;
  has_password?: boolean;
  onboarding_complete?: boolean;
};
export type Lead = {
  id: number;
  name: string;
  company: string | null;
  industry: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  source: string | null;
  source_ref: string | null;
  stage: string;
  notes: string | null;
  updated_at?: string;
  created_at?: string;
  follow_up_on?: string | null;
  fit_score?: number | null;
  score_kind?: "ai" | "rules";
  score_reasons?: string[];
  analyzed_at?: string | null;
  research?: {summary: string; reasons: string[]; next_step: string} | null;
  analysis_stale?: boolean;
};
export type PublicLead = Omit<Lead, "id" | "stage"> & { source_ref: string };
export type Thread = { thread_id: string; title: string; updated_at: string };
export type Turn = {
  id: number;
  message: string;
  reply: string;
  created_at: string;
};
export type Draft = {
  version?: string;
  id: number;
  lead_id: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  channel: string;
  subject: string | null;
  body: string;
  status: string;
  sent_manually: boolean;
  created_at: string;
  campaign_task_id?: number | null;
  campaign_id?: number | null;
  campaign_name?: string | null;
  campaign_sendable?: boolean;
};
export const STAGES = [
  "new",
  "contacted",
  "replied",
  "meeting",
  "won",
  "lost",
] as const;
export type TeamSummary = { id: string; name: string; role: "owner" | "member" };
const TEAM_KEY = "outrivo_active_workspace";
export function selectedTeam() {
  return typeof window === "undefined" ? "" : sessionStorage.getItem(TEAM_KEY) || "";
}
export function chooseTeam(id: string) {
  if (id) sessionStorage.setItem(TEAM_KEY, id); else sessionStorage.removeItem(TEAM_KEY);
  window.dispatchEvent(new Event("outrivo:scope-changed"));
}
export function isSharedPage(path: string) {
  return /^\/(dashboard|today|leads|campaigns|outreach|assistant|history)(?:\/|$)/.test(path);
}
function sharedApi(path: string) {
  return /^(chat|threads|dashboard|daily-plan|leads|campaigns|campaign-templates|campaign-tasks|outreach|discovery)(?:[/?]|$)/.test(path);
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public requestId?: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const team = typeof window !== "undefined" && isSharedPage(window.location.pathname) && sharedApi(path) ? selectedTeam() : "";
  const res = await fetch("/api/agent/" + path, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Outrivo-Request": "1", ...(team ? {"X-Outrivo-Workspace": team} : {}) },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const result = await res.json();
  if (!res.ok) {
    const detail =
      typeof result.detail === "string"
        ? result.detail
        : typeof result.reply === "string"
          ? result.reply
          : "Check the fields and try again.";
    if (
      res.status === 401 &&
      !path.startsWith("auth/") &&
      typeof window !== "undefined"
    )
      window.location.assign("/login");
    const rid = res.headers.get("x-request-id") || undefined;
    throw new ApiError(detail + (rid && res.status >= 500 ? " (Reference: " + rid + ")" : ""), res.status, rid);
  }
  if (method !== "GET" && typeof window !== "undefined") {
    if (/^teams(?:[/?]|$)/.test(path)) window.dispatchEvent(new Event("outrivo:teams-changed"));
    if (/^auth\/(onboarding|verification|password)(?:[/?]|$)/.test(path)) window.dispatchEvent(new Event("outrivo:account-changed"));
  }
  return result as T;
}
export const date = (value: string) =>
  new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
export const display = (lead: { name: string; company?: string | null }) =>
  lead.company || lead.name;
export function safeUrl(url: string | null | undefined) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return ["http:", "https:"].includes(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}

export type AuthOptions = { google: boolean; email: boolean };
export async function startGoogle(mode: "login" | "link" = "login") {
  const res = await fetch("/api/auth/google/start", {
    method: "POST", headers: { "Content-Type": "application/json", "X-Outrivo-Request": "1" },
    body: JSON.stringify({ mode }), cache: "no-store",
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.detail || "Google sign-in is unavailable.");
  window.location.assign(result.url);
}
