import type { Engagement, InboxCategory, QuizAnswers, ScorePart } from "./types";

/**
 * Lead score, 0-100. Deterministic: the same signals always give the same
 * number, so the owner can see why a lead sits where it does.
 *
 * Four parts, each with a maximum. A part the source cannot know (no email on
 * a LinkedIn reply, no quiz for a cold-email reply) is left out of both the
 * points and the maximum, so a lead is not punished for its channel:
 *
 *   engagement  30  replied 20, opened 5, each further inbound message 5 (one counted)
 *   domain      15  company domain 15, free mailbox 4
 *   quiz        40  monthly revenue 15, typical client value 15, start timeline 10
 *                   (only "within about 2 weeks" counts as ready)
 *   intent      25  interested 25, question 18, objection 10, not now 5
 *
 * Unsubscribe and spam score 0; out of office is capped at 15.
 */

export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "yahoo.co.uk", "ymail.com", "hotmail.com", "hotmail.co.uk", "outlook.com", "live.com", "live.co.uk",
  "msn.com", "icloud.com", "me.com", "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "mail.com", "zoho.com",
  "yandex.com", "btinternet.com", "sky.com", "virginmedia.com", "comcast.net", "verizon.net", "att.net", "fastmail.com", "hey.com",
]);

export function emailDomain(email: string | null | undefined) {
  const m = email?.trim().toLowerCase().match(/^[^@\s]+@([^@\s]+\.[^@\s]+)$/);
  return m ? m[1] : null;
}

export function isFreeEmailDomain(email: string | null | undefined) {
  const d = emailDomain(email);
  return d ? FREE_EMAIL_DOMAINS.has(d) : false;
}

/**
 * The lower bound of a money answer, in whole units: "$30k-$100k" is 30000,
 * "100k+" is 100000, "Under $10k" is just below 10000. Null when no number.
 */
export function moneyLowerBound(answer: string | null | undefined): number | null {
  if (!answer) return null;
  const s = answer.toLowerCase().replace(/,/g, "");
  const m = s.match(/(\d+(?:\.\d+)?)\s*(k|m|thousand|million)?/);
  if (!m) return null;
  const mult = m[2] === "k" || m[2] === "thousand" ? 1_000 : m[2] === "m" || m[2] === "million" ? 1_000_000 : 1;
  const n = Number(m[1]) * mult;
  return /under|less than|below|up to|<|^0\s*[-–]/.test(s) ? n - 1 : n;
}

/** Only "within about 2 weeks" counts as ready to start. */
export function isReadyTimeline(answer: string | null | undefined) {
  if (!answer) return false;
  const s = answer.toLowerCase().replace(/[_-]+/g, " ");
  return /\b(within|in|next)\s+(about\s+|around\s+|roughly\s+|~\s*)?(2|two)\s+weeks?\b/.test(s) || /^(within )?(about )?2 weeks?$/.test(s.trim());
}

function band(value: number | null, steps: [number, number][]) {
  if (value == null) return null;
  let pts = 0;
  for (const [min, p] of steps) if (value >= min) pts = p;
  return pts;
}

export function revenuePoints(answer?: string | null) {
  return band(moneyLowerBound(answer), [[0, 2], [10_000, 6], [30_000, 11], [100_000, 15]]);
}

export function clientValuePoints(answer?: string | null) {
  return band(moneyLowerBound(answer), [[0, 2], [1_000, 7], [5_000, 11], [20_000, 15]]);
}

const INTENT_POINTS: Record<InboxCategory, number> = { interested: 25, question: 18, objection: 10, not_now: 5, out_of_office: 0, unsubscribe: 0, spam: 0 };

export type ScoreInput = {
  engagement: Engagement;
  inboundCount: number;
  email?: string | null;
  quiz?: QuizAnswers | null;
  category?: InboxCategory | null;
};

export function scoreLead(input: ScoreInput): { score: number; parts: ScorePart[] } {
  const parts: ScorePart[] = [];

  const extra = input.inboundCount > 1 ? 5 : 0;
  const eng = (input.engagement.replied ? 20 : 0) + (input.engagement.opened ? 5 : 0) + extra;
  parts.push({ key: "engagement", label: "Engagement", points: eng, max: 30, note: [input.engagement.replied ? "replied" : "no reply", input.engagement.opened === null ? "opens unknown" : input.engagement.opened ? "opened" : "not opened", extra ? `${input.inboundCount} messages` : null].filter(Boolean).join(", ") });

  const domain = emailDomain(input.email);
  if (domain) {
    const free = FREE_EMAIL_DOMAINS.has(domain);
    parts.push({ key: "domain", label: "Email domain", points: free ? 4 : 15, max: 15, note: free ? `free mailbox (${domain})` : `company domain (${domain})` });
  }

  if (input.quiz && (input.quiz.monthlyRevenue || input.quiz.typicalClientValue || input.quiz.startTimeline)) {
    const r = revenuePoints(input.quiz.monthlyRevenue) ?? 0;
    const v = clientValuePoints(input.quiz.typicalClientValue) ?? 0;
    const ready = isReadyTimeline(input.quiz.startTimeline);
    parts.push({ key: "quiz", label: "Quiz answers", points: r + v + (ready ? 10 : 0), max: 40, note: `revenue ${r}/15, client value ${v}/15, ${ready ? "ready within 2 weeks" : "not ready within 2 weeks"}` });
  }

  if (input.category) {
    parts.push({ key: "intent", label: "Intent", points: INTENT_POINTS[input.category], max: 25, note: input.category.replace(/_/g, " ") });
  }

  const max = parts.reduce((s, p) => s + p.max, 0);
  let score = max ? Math.round((100 * parts.reduce((s, p) => s + p.points, 0)) / max) : 0;
  if (input.category === "unsubscribe" || input.category === "spam") score = 0;
  if (input.category === "out_of_office") score = Math.min(score, 15);
  return { score: Math.max(0, Math.min(100, score)), parts };
}
