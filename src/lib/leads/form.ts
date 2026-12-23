import { tallyFields } from "@/lib/inbox/adapters";
import { moneyLowerBound } from "@/lib/inbox/scoring";

/**
 * The application form (Tally, two steps) turned into one lead. Pure.
 *
 * Step 1 asks who they are; step 2 is about the business and carries their name
 * and email over. Fields are matched on their label, so rewording a question
 * slightly does not break it. VERIFY the labels with a live payload: these are
 * from the forms as described on 22 December, not from a real delivery.
 */
export type FormAnswers = {
  ref: string;
  formId: string | null;
  at: Date | null;
  email: string;
  name: string | null;
  company: string | null;
  website: string | null;
  phone: string | null;
  sells: string | null;
  revenue: string | null;
  spend: string | null;
  start: string | null;
  followers: string | null;
  /** Anything answered that no rule recognised, so nothing is lost. */
  other: { label: string; value: string }[];
};

const RULES: { key: Exclude<keyof FormAnswers, "ref" | "formId" | "at" | "other">; label: RegExp; type?: RegExp }[] = [
  { key: "email", label: /e-?mail/i, type: /EMAIL/ },
  { key: "phone", label: /phone|mobile|cell/i, type: /PHONE/ },
  { key: "website", label: /website|web ?site|\burl\b/i, type: /LINK/ },
  { key: "spend", label: /spend|budget|marketing (cost|invest)/i },
  { key: "revenue", label: /revenue|turnover|(make|making|bring) .*(month|year)/i },
  { key: "followers", label: /follower|audience|following/i },
  { key: "start", label: /\bstart\b|timeline|how soon|\bwhen\b/i },
  { key: "sells", label: /what (do|does) .*(sell|do|offer)|\bsell\b|describe .*business/i },
  { key: "company", label: /company|business name|firm name/i },
  { key: "name", label: /\bname\b/i },
];

export function parseApplicationForm(body: unknown): { ok: true; form: FormAnswers } | { ok: false; reason: string } {
  const b = (body ?? {}) as { eventType?: unknown; eventId?: unknown; createdAt?: unknown; data?: Record<string, unknown> };
  if (b.eventType !== "FORM_RESPONSE") return { ok: false, reason: "not a form response" };
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const data = b.data ?? {};
  const got: Partial<Record<(typeof RULES)[number]["key"], string>> = {};
  const other: FormAnswers["other"] = [];
  for (const f of tallyFields(body)) {
    const rule = RULES.find((r) => !(r.key in got) && (r.type?.test(f.type) || r.label.test(f.label)));
    if (rule) got[rule.key] = f.value;
    else other.push({ label: f.label.slice(0, 120), value: f.value.slice(0, 1000) });
  }
  const ref = s(data.responseId) ?? s(data.submissionId) ?? s(b.eventId);
  const email = got.email?.toLowerCase() ?? null;
  if (!ref) return { ok: false, reason: "no response id" };
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, reason: "no readable email" };
  const at = s(data.createdAt) ?? s(b.createdAt);
  const when = at ? new Date(at) : null;
  return {
    ok: true,
    form: {
      ref, formId: s(data.formId), at: when && !Number.isNaN(when.getTime()) ? when : null, email,
      name: got.name ?? null, company: got.company ?? null, website: got.website ?? null, phone: got.phone ?? null,
      sells: got.sells ?? null, revenue: got.revenue ?? null, spend: got.spend ?? null, start: got.start ?? null, followers: got.followers ?? null, other,
    },
  };
}

/** The $30K a month floor (offer lock, 18 December 2026). */
export const MONTHLY_FLOOR = 30_000;
/** A bad fit is asked again after this long. */
export const RECHECK_DAYS = 90;

export type Fit = "good" | "not_yet";

/**
 * Good fit, not yet, or null when the answer doesn't say. Only monthly dollar
 * answers are judged: our own site form asks for yearly pounds, which a person
 * should read rather than a rule convert.
 */
export function fitFor(source: string, revenue: string | null | undefined): Fit | null {
  if (source !== "tally" || !revenue) return null;
  const low = moneyLowerBound(revenue);
  if (low === null) return null;
  return low >= MONTHLY_FLOOR ? "good" : "not_yet";
}
