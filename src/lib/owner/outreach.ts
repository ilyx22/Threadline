import type { KpiKey } from "./kpis";

/**
 * The owner's daily outreach, as steps a person can be on.
 *
 * Pure: no database, tested in outreach.test.ts. A tick moves someone from
 * their current step to the next one with a date, and says which numbers it
 * counts towards. The server (outreach-log.ts) is the only thing that applies it.
 */

export type MethodKey = "dream100" | "instagram" | "linkedin" | "calls" | "email";

export type Method = {
  key: MethodKey;
  label: string;
  slug: string;
  /** The number this method is judged on each day. */
  send: KpiKey;
  /** What one of them is called, plural. */
  unit: string;
  /** Other numbers shown at the top. */
  also: KpiKey[];
  /** Roughly how long a sitting takes, for the "how long have you got?" filter. */
  minutes: number;
  /** The routine block this belongs to, when it has one. */
  routine: string[];
  /** The number is a limit, not a target: never offer more new people than this. */
  limit?: boolean;
};

/** In the order they are worked through the day. */
export const METHODS: Method[] = [
  { key: "dream100", label: "Dream 100", slug: "dream-100", send: "looms", unit: "Looms", also: ["loom_replies"], minutes: 45, routine: ["looms_posts"] },
  { key: "instagram", label: "Instagram", slug: "instagram", send: "ig_dms", unit: "DMs", also: ["ig_replies", "ig_positive", "ig_booked"], minutes: 15, routine: ["ig_dms_1"] },
  { key: "linkedin", label: "LinkedIn", slug: "linkedin", send: "li_requests", unit: "requests", also: ["li_accepted", "li_dms", "li_replies"], minutes: 15, routine: ["linkedin"], limit: true },
  { key: "calls", label: "Cold calls", slug: "cold-calls", send: "dials", unit: "dials", also: ["pickups", "call_convos", "call_bookings"], minutes: 120, routine: ["dials"] },
  { key: "email", label: "Cold email", slug: "cold-email", send: "emails", unit: "emails", also: ["email_replies"], minutes: 10, routine: [] },
];

export function methodBySlug(slug: string): Method | undefined {
  return METHODS.find((m) => m.slug === slug);
}
export function method(key: MethodKey): Method {
  return METHODS.find((m) => m.key === key)!;
}
export const methodHref = (m: Method) => `/admin/sales/${m.slug}`;

/** The number a reply on this method counts towards. */
export const REPLY_KPI: Record<MethodKey, KpiKey | null> = {
  dream100: "loom_replies",
  instagram: "ig_replies",
  linkedin: "li_replies",
  calls: null,
  email: "email_replies",
};

/** A number a person can only count towards once, however often they are ticked. */
export const ONCE_PER_PERSON: ReadonlySet<KpiKey> = new Set<KpiKey>([
  "ig_dms", "ig_replies", "ig_positive", "ig_scripts", "ig_links", "ig_booked",
  "looms", "loom_replies", "li_requests", "li_accepted", "li_replies", "email_replies", "call_bookings",
]);

export const STEP_KEYS = [
  "loom", "loom_followup",
  "ig_opener", "ig_nudge_1", "ig_nudge_2", "ig_script", "ig_script_nudge", "ig_link_nudge",
  "li_connect", "li_message", "li_withdraw", "li_followup",
  "call",
] as const;
export type StepKey = (typeof STEP_KEYS)[number];

export type Outcome = {
  key: string;
  label: string;
  kpis: KpiKey[];
  /** What happens next: a step in N days, or nothing more for now. */
  next: { step: StepKey; days: number } | "rest" | "closed";
  /** Instagram funnel stage this moves them to. */
  igStage?: string;
  /** They answered: they leave the outreach list. */
  state?: "replied" | "booked" | "lost";
  /** They asked for a day and time: the screen asks for it. */
  asksWhen?: boolean;
  /** They must never be contacted again, on any channel. */
  noContact?: boolean;
  /** The number was wrong: take it off the record. */
  badNumber?: boolean;
};

export type Step = {
  method: MethodKey;
  /** Shown under the person's name. */
  label: string;
  /** Written on the record as the next action. */
  action: string;
  /** A repeating step stops after this many. */
  max?: number;
  /** Where a repeating step goes when it stops. Otherwise they rest. */
  then?: { step: StepKey; days: number };
  /** The first contact with someone new (limited to the day's target). */
  first?: boolean;
  outcomes: Outcome[];
};

/** Days before someone who never answered can be tried again. */
export const REST_DAYS = 90;

export const STEPS: Record<StepKey, Step> = {
  loom: { method: "dream100", label: "new", action: "Record and send their Loom", first: true, outcomes: [{ key: "sent", label: "Loom sent", kpis: ["looms"], next: { step: "loom_followup", days: 3 } }] },
  // Every 3 days, up to 10 touches in all (DREAM100_PACK 1.5).
  loom_followup: { method: "dream100", label: "follow-up", action: "Follow up on their Loom with something new", max: 9, outcomes: [{ key: "sent", label: "Follow-up sent", kpis: [], next: { step: "loom_followup", days: 3 } }] },

  ig_opener: { method: "instagram", label: "first message", action: "Send Instagram opener", first: true, outcomes: [{ key: "sent", label: "Sent", kpis: ["ig_dms"], next: { step: "ig_nudge_1", days: 1 }, igStage: "opener_sent" }] },
  ig_nudge_1: { method: "instagram", label: "nudge 1 of 2", action: "Nudge on Instagram (1 of 2)", outcomes: [{ key: "sent", label: "Sent", kpis: [], next: { step: "ig_nudge_2", days: 3 } }] },
  ig_nudge_2: { method: "instagram", label: "nudge 2 of 2", action: "Nudge on Instagram (2 of 2)", outcomes: [{ key: "sent", label: "Sent", kpis: [], next: { step: "li_connect", days: 1 } }] },
  ig_script: { method: "instagram", label: "send their script", action: "Send the free script", outcomes: [{ key: "sent", label: "Script sent", kpis: ["ig_scripts"], next: { step: "ig_script_nudge", days: 1 }, igStage: "script_sent" }] },
  ig_script_nudge: { method: "instagram", label: "nudge about the script", action: "Nudge about the script", max: 6, outcomes: [
    { key: "sent", label: "Nudge sent", kpis: [], next: { step: "ig_script_nudge", days: 2 } },
    { key: "link", label: "Sent the call link", kpis: ["ig_links"], next: { step: "ig_link_nudge", days: 2 }, igStage: "link_sent" },
  ] },
  ig_link_nudge: { method: "instagram", label: "nudge about the call", action: "Nudge about the call link", max: 5, outcomes: [
    { key: "sent", label: "Nudge sent", kpis: [], next: { step: "ig_link_nudge", days: 2 } },
    { key: "booked", label: "Booked", kpis: ["ig_booked"], next: "rest", igStage: "booked", state: "booked" },
  ] },

  li_connect: { method: "linkedin", label: "connect", action: "Connect on LinkedIn", first: true, outcomes: [{ key: "sent", label: "Request sent", kpis: ["li_requests"], next: { step: "li_message", days: 1 } }] },
  // Looked at on days 1, 4, 7, 10 and 13; still not accepted on day 14 means take the request back.
  li_message: { method: "linkedin", label: "message if they accepted", action: "Message them on LinkedIn if they accepted", max: 5, then: { step: "li_withdraw", days: 1 }, outcomes: [
    { key: "waiting", label: "Not accepted yet", kpis: [], next: { step: "li_message", days: 3 } },
    { key: "sent", label: "Message sent", kpis: ["li_accepted", "li_dms"], next: { step: "li_followup", days: 4 } },
  ] },
  li_withdraw: { method: "linkedin", label: "take the request back", action: "Withdraw the LinkedIn request", outcomes: [
    { key: "accepted", label: "They accepted after all", kpis: ["li_accepted"], next: { step: "li_message", days: 0 } },
    { key: "withdrawn", label: "Request withdrawn", kpis: [], next: "rest" },
  ] },
  li_followup: { method: "linkedin", label: "follow-up", action: "Follow up on LinkedIn", max: 2, outcomes: [{ key: "sent", label: "Follow-up sent", kpis: ["li_dms"], next: { step: "li_followup", days: 5 } }] },

  call: { method: "calls", label: "call", action: "Call them", max: 7, first: true, outcomes: [
    { key: "no_answer", label: "No answer", kpis: ["dials"], next: { step: "call", days: 1 } },
    { key: "gatekeeper", label: "Someone else answered", kpis: ["dials"], next: { step: "call", days: 1 } },
    { key: "callback", label: "Call back later", kpis: ["dials", "pickups"], next: { step: "call", days: 1 }, asksWhen: true },
    { key: "spoke", label: "Good talk, not booked", kpis: ["dials", "pickups", "call_convos"], next: { step: "call", days: 7 } },
    { key: "not_interested", label: "Not interested", kpis: ["dials", "pickups"], next: "rest" },
    { key: "wrong_number", label: "Wrong number", kpis: ["dials"], next: "closed", badNumber: true },
    { key: "never", label: "Never call again", kpis: ["dials", "pickups"], next: "closed", state: "lost", noContact: true },
    { key: "booked", label: "Booked", kpis: ["dials", "pickups", "call_convos", "call_bookings"], next: "rest", state: "booked" },
  ] },
};

export type OutreachPerson = {
  state: string;
  channel: string | null;
  igStage: string | null;
  firstTouchAt: Date | null;
  outreachStep: string | null;
  noContactAt?: Date | null;
};

const isStep = (v: string | null): v is StepKey => v !== null && (STEP_KEYS as readonly string[]).includes(v);

/** Which method a prospect's free-text channel belongs to. */
export function methodOfChannel(channel: string | null): MethodKey | null {
  const c = (channel ?? "").toLowerCase();
  if (c.includes("instagram") || c === "ig") return "instagram";
  if (c.includes("linkedin")) return "linkedin";
  if (c.includes("loom") || c.includes("dream")) return "dream100";
  if (c.includes("call") || c.includes("phone") || c.includes("dial")) return "calls";
  if (c.includes("mail")) return "email";
  return null;
}

/** States someone can be in and still be on an outreach list. */
const OUTREACH_STATES = new Set(["new", "qualified_a", "qualified_b", "contacted"]);

/**
 * The step someone is on, or null when there is nothing to do by hand: they
 * answered (that is the Inbox), they are finished, or they still need checking.
 */
export function currentStep(p: OutreachPerson): StepKey | null {
  if (p.noContactAt) return null;
  if (p.igStage) {
    // Someone who said yes on Instagram stays on the list until they book.
    if (["replied", "booked", "lost"].includes(p.igStage)) return null;
    if (["won", "lost", "not_fit"].includes(p.state)) return null;
    if (isStep(p.outreachStep)) return p.outreachStep;
    if (p.outreachStep === "done") return null;
    if (p.igStage === "to_dm") return "ig_opener";
    if (p.igStage === "opener_sent") return "ig_nudge_1";
    if (p.igStage === "positive") return "ig_script";
    if (p.igStage === "script_sent") return "ig_script_nudge";
    if (p.igStage === "link_sent") return "ig_link_nudge";
    return null;
  }
  if (!OUTREACH_STATES.has(p.state)) return null;
  if (isStep(p.outreachStep)) return p.outreachStep;
  if (p.outreachStep === "done") return null;
  // Sourced but not yet checked for fit: not on a list until it is.
  if (p.state === "new") return null;
  switch (methodOfChannel(p.channel)) {
    case "dream100":
      return p.firstTouchAt ? "loom_followup" : "loom";
    case "linkedin":
      return p.firstTouchAt ? "li_message" : "li_connect";
    case "calls":
      return "call";
    default:
      return null;
  }
}

export type Move = {
  outcome: Outcome;
  outreachStep: StepKey | "done";
  outreachCount: number;
  nextAction: string;
  /** Days until it is due. */
  days: number;
};

/** What a tick does. Throws on an outcome that step does not have. */
export function advance(step: StepKey, outcomeKey: string, count: number): Move {
  const def = STEPS[step];
  const outcome = def.outcomes.find((o) => o.key === outcomeKey);
  if (!outcome) throw new Error(`${step} has no outcome ${outcomeKey}`);
  if (outcome.state === "booked") return { outcome, outreachStep: "done", outreachCount: 0, nextAction: "Prepare for the call", days: 0 };
  if (outcome.next === "closed") return outcome.badNumber ? { outcome, outreachStep: step, outreachCount: 0, nextAction: "Find a working number", days: 0 } : { outcome, outreachStep: "done", outreachCount: 0, nextAction: "Closed", days: 0 };
  const repeating = outcome.next !== "rest" && outcome.next.step === step;
  const done = repeating ? count + 1 : 0;
  if (repeating && def.max !== undefined && done >= def.max && def.then) return { outcome, outreachStep: def.then.step, outreachCount: 0, nextAction: STEPS[def.then.step].action, days: def.then.days };
  // A day and time they asked for is always kept, however many tries it took.
  if (outcome.next === "rest" || (repeating && !outcome.asksWhen && def.max !== undefined && done >= def.max))
    return { outcome, outreachStep: "done", outreachCount: 0, nextAction: "Try again with something new", days: REST_DAYS };
  return { outcome, outreachStep: outcome.next.step, outreachCount: done, nextAction: STEPS[outcome.next.step].action, days: outcome.next.days };
}

/** The kind of answer the owner logs by hand. */
export const REPLY_ANSWERS = ["yes", "question", "not_now", "no"] as const;
export type ReplyAnswer = (typeof REPLY_ANSWERS)[number];
export const REPLY_ANSWER_LABEL: Record<ReplyAnswer, string> = { yes: "Yes", question: "Asked something", not_now: "Not now", no: "No" };

/** Which numbers a logged reply counts towards. */
export function replyKpis(m: MethodKey, answer: ReplyAnswer): KpiKey[] {
  const base = REPLY_KPI[m];
  return [...(base ? [base] : []), ...(m === "instagram" && answer === "yes" ? (["ig_positive"] as KpiKey[]) : [])];
}

/** Days until "not now" comes back. */
export const NOT_NOW_DAYS = 30;
