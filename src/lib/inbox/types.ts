import type { LeadChannel } from "@/lib/leads";

/**
 * Owner inbox: shared shapes. Pure (no database, no server-only imports), so
 * adapters, scoring and the rule classifier can be unit-tested with fixtures.
 */

export const INBOX_SOURCES = ["smartlead", "heyreach", "manychat", "quiz"] as const;
export type InboxSource = (typeof INBOX_SOURCES)[number];

export const SOURCE_LABEL: Record<InboxSource, string> = {
  smartlead: "Cold email (Smartlead)",
  heyreach: "LinkedIn (HeyReach)",
  manychat: "Instagram (ManyChat)",
  quiz: "Quiz",
};

/** The existing lead channel each source lands on. */
export const SOURCE_CHANNEL: Record<InboxSource, LeadChannel> = {
  smartlead: "email",
  heyreach: "linkedin_dm",
  manychat: "instagram_dm",
  quiz: "website_form",
};

/** Inquiry.source: replies to our own outreach are outbound; the rest came from content. */
export const SOURCE_ORIGIN: Record<InboxSource, "outbound" | "content"> = {
  smartlead: "outbound",
  heyreach: "outbound",
  manychat: "content",
  quiz: "content",
};

export const INBOX_CATEGORIES = ["interested", "question", "not_now", "objection", "unsubscribe", "out_of_office", "spam"] as const;
export type InboxCategory = (typeof INBOX_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<InboxCategory, string> = {
  interested: "Interested",
  question: "Question",
  not_now: "Not now",
  objection: "Objection",
  unsubscribe: "Unsubscribe",
  out_of_office: "Out of office",
  spam: "Spam",
};

/** Categories that get a drafted reply. */
export const DRAFTABLE: readonly InboxCategory[] = ["interested", "question"];

export type QuizAnswers = {
  monthlyRevenue?: string | null;
  typicalClientValue?: string | null;
  startTimeline?: string | null;
};

export type Engagement = {
  /** The person wrote to us (a reply, a DM, a quiz submission). */
  replied: boolean;
  /** An email open is known. Null when the source cannot say. */
  opened: boolean | null;
};

/** One inbound message, normalised from any source. */
export type NormalisedInbound = {
  source: InboxSource;
  /** The provider's id for this delivery; a repeat is ignored. */
  externalRef: string;
  name: string;
  email?: string | null;
  company?: string | null;
  profileUrl?: string | null;
  message: string;
  occurredAt?: Date | null;
  engagement: Engagement;
  quiz?: QuizAnswers | null;
  /** Campaign or form name, for the thread header. Never secrets. */
  context?: string | null;
};

export type AdapterResult =
  | { ok: true; lead: NormalisedInbound }
  /** A delivery we recognise but do not act on (an open event, a sent message). */
  | { ok: false; ignored: string }
  /** A delivery we cannot read. */
  | { ok: false; invalid: string };

/** What is stored in Inquiry.inboxSignals (JSON). */
export type InboxSignals = {
  sources?: InboxSource[];
  engagement?: Engagement;
  quiz?: QuizAnswers | null;
  inboundCount?: number;
  scoreParts?: ScorePart[];
  classifiedBy?: "ai" | "demo" | "rules";
  reason?: string;
  context?: string | null;
  notifiedAt?: string | null;
  /** Reminders: the message they are about, and the last one sent (0, 5 or 15). */
  remindedFor?: string | null;
  reminded?: number;
};

export type ScorePart = { key: "engagement" | "domain" | "quiz" | "intent"; label: string; points: number; max: number; note: string };
