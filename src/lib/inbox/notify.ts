import { appUrl } from "@/lib/app-url";
import { sideEffectsAllowed } from "@/lib/env";
import { log } from "@/lib/log";
import type { InboxCategory, InboxSource } from "./types";

/**
 * Telling the owner that someone is waiting.
 *
 * The one real channel is a Slack incoming webhook, OWNER_SLACK_WEBHOOK_URL.
 * It is off until that is set, and only runs in production. A message holds the
 * person's name, the channel and a link: never what they wrote, and never an
 * email address or profile link.
 */
export type HotLeadEvent = { inquiryId: string; name: string; source: InboxSource; category: InboxCategory; score: number };
/** minutes: how long they have waited in working minutes (0, 5 or 15). */
export type WaitingEvent = { inquiryId: string; name: string; channel: string; minutes: number };

export type OpenedEvent = { prospectId: string; name: string };

export interface OwnerNotifier {
  readonly name: string;
  notifyHotLead(event: HotLeadEvent): Promise<void>;
  /** Absent when no real channel is connected. */
  notifyWaiting?(event: WaitingEvent): Promise<void>;
  /** A Dream 100 person opened their page for the first time. */
  notifyOpened?(event: OpenedEvent): Promise<void>;
}

/** A lead is hot when it wants a conversation and scores at least this. */
export const HOT_SCORE = 60;

export function isHot(category: InboxCategory, score: number) {
  return (category === "interested" || category === "question") && score >= HOT_SCORE;
}

export const logNotifier: OwnerNotifier = {
  name: "log",
  async notifyHotLead(event) {
    // The name is not logged: logs leave the app.
    log("info", "inbox.hot_lead", { inquiryId: event.inquiryId, source: event.source, category: event.category, score: event.score });
  },
};

/** Slack's own escaping, so a name can never become a mention or a link. */
const escapeSlack = (s: string) => s.replace(/[\r\n]+/g, " ").slice(0, 80).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function slackText(e: WaitingEvent, base = appUrl()): string {
  const who = `${escapeSlack(e.name)} (${escapeSlack(e.channel)})`;
  const lead = e.minutes === 0 ? `${who} is waiting for a reply.` : e.minutes >= 15 ? `Late: ${who} has waited ${e.minutes} minutes.` : `${who} has waited ${e.minutes} minutes.`;
  return `${lead} <${base.replace(/\/$/, "")}/admin/inbox?lead=${encodeURIComponent(e.inquiryId)}|Open it>`;
}

export function slackOpenedText(e: OpenedEvent, base = appUrl()): string {
  return `${escapeSlack(e.name)} just opened their page. Message them now. <${base.replace(/\/$/, "")}/admin/sales/dream-100?who=${encodeURIComponent(e.prospectId)}|Open it>`;
}

export function slackNotifier(url: string, send: typeof fetch = fetch): OwnerNotifier {
  const post = async (text: string) => {
    const r = await send(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(5000) });
    // Never put the URL in an error: it is a credential.
    if (!r.ok) throw new Error(`Slack answered ${r.status}`);
  };
  return {
    name: "slack",
    notifyHotLead: logNotifier.notifyHotLead,
    notifyWaiting: (event) => post(slackText(event)),
    notifyOpened: (event) => post(slackOpenedText(event)),
  };
}

export type SlackStatus = "connected" | "not_connected" | "bad_url";

export function slackStatus(env: Record<string, string | undefined> = process.env): SlackStatus {
  const url = env.OWNER_SLACK_WEBHOOK_URL?.trim();
  if (!url) return "not_connected";
  return /^https:\/\/hooks\.slack\.com\/services\/\S+$/.test(url) ? "connected" : "bad_url";
}

let override: OwnerNotifier | null = null;

export function ownerNotifier(): OwnerNotifier {
  if (override) return override;
  return slackStatus() === "connected" && sideEffectsAllowed() ? slackNotifier(process.env.OWNER_SLACK_WEBHOOK_URL!.trim()) : logNotifier;
}

/** Replace the notifier in tests. Null goes back to whatever is configured. */
export function setOwnerNotifier(n: OwnerNotifier | null) {
  override = n;
}
