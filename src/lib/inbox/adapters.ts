import { createHash } from "node:crypto";
import type { AdapterResult, InboxSource, NormalisedInbound, QuizAnswers } from "./types";

/**
 * Source adapters: one provider payload in, one NormalisedInbound out.
 *
 * Pure functions. Each is written against the provider's documented sample
 * (fixtures in ./fixtures, one file per provider). None has yet been checked
 * against a live delivery from Threadline's own accounts:
 *
 *   smartlead  VERIFY with a live payload. EMAIL_REPLY webhook (Smartlead
 *              help centre "Webhooks" sample). Which of to_email / sl_lead_email
 *              is the lead must be confirmed on the first real reply.
 *   heyreach   VERIFY with a live payload. "Every message reply received"
 *              webhook (HeyReach webhook docs sample).
 *   manychat   VERIFY with a live payload. ManyChat External Request: the body
 *              is the JSON template the owner types into the action (documented
 *              in fixtures/manychat.json); ManyChat's "Add full contact data"
 *              shape is read too.
 *   quiz       Threadline's own shape (fixtures/quiz.json), plus Tally's
 *              FORM_RESPONSE webhook (VERIFY with a live payload: field labels).
 *
 * Unknown fields are ignored; a payload with no readable person or message is
 * `invalid`; an event that is not an inbound message is `ignored`.
 */

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const first = (...vs: unknown[]) => {
  for (const v of vs) {
    const s = str(v);
    if (s) return s;
  }
  return null;
};
const date = (v: unknown): Date | null => {
  const s = str(v);
  if (!s) return null;
  const d = /^\d{10,13}$/.test(s) ? new Date(s.length === 10 ? Number(s) * 1000 : Number(s)) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
const shortHash = (...parts: (string | null | undefined)[]) => createHash("sha256").update(parts.map((p) => p ?? "").join("\u0000")).digest("hex").slice(0, 24);
const fullName = (o: Record<string, unknown>) => first(o.full_name, o.fullName, o.name, [str(o.first_name), str(o.last_name)].filter(Boolean).join(" "));

/** Plain text from an email HTML body. Enough for classification and the thread view. */
export function htmlToText(html: string) {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Drop the quoted original from an email reply ("On … wrote:", "> …", forwarded headers). */
export function stripQuoted(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (/^\s*On .{4,200}wrote:\s*$/i.test(line)) break;
    if (/^\s*-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(line)) break;
    if (/^\s*From:\s.+/i.test(line) && out.length > 0) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

/* -------------------------------- Smartlead -------------------------------- */

export function fromSmartlead(body: unknown): AdapterResult {
  const b = obj(body);
  const event = (str(b.event_type) ?? "").toUpperCase();
  if (event && event !== "EMAIL_REPLY") return { ok: false, ignored: `smartlead event ${event}` };
  const reply = obj(b.reply_message);
  const lead = obj(b.lead_data ?? b.lead);
  const email = first(b.sl_lead_email, b.lead_email, lead.email, b.to_email);
  const raw = first(reply.text, b.reply_body ? htmlToText(String(b.reply_body)) : null, reply.html ? htmlToText(String(reply.html)) : null);
  if (!email || !raw) return { ok: false, invalid: "smartlead reply without a lead email or reply text" };
  const message = stripQuoted(raw) || raw;
  const occurredAt = date(reply.time) ?? date(b.event_timestamp);
  const name = first(b.to_name, b.lead_name, fullName(lead)) ?? email.split("@")[0];
  const externalRef = first(reply.message_id) ?? `sl:${first(b.stats_id, b.sl_email_lead_map_id) ?? ""}:${shortHash(email, raw, occurredAt?.toISOString())}`;
  return {
    ok: true,
    lead: {
      source: "smartlead",
      externalRef: externalRef.slice(0, 300),
      name,
      email,
      company: first(lead.company_name, b.company_name),
      message,
      occurredAt,
      // A reply implies the email was opened.
      engagement: { replied: true, opened: true },
      context: first(b.campaign_name) ? `Campaign: ${first(b.campaign_name)}` : null,
    },
  };
}

/* -------------------------------- HeyReach -------------------------------- */

export function fromHeyReach(body: unknown): AdapterResult {
  const b = obj(body);
  const event = (first(b.event_type, b.eventType, b.type) ?? "").toLowerCase();
  if (event && !/repl/.test(event)) return { ok: false, ignored: `heyreach event ${event}` };
  const lead = obj(b.lead);
  const messages = arr(b.recent_messages ?? b.messages).map(obj);
  // The newest message the lead wrote (is_reply true); fall back to the newest message.
  const fromLead = messages.filter((m) => m.is_reply === true || m.isReply === true);
  const latest = (fromLead.length ? fromLead : messages).slice().sort((a, b2) => (date(a.creation_time ?? a.createdAt)?.getTime() ?? 0) - (date(b2.creation_time ?? b2.createdAt)?.getTime() ?? 0)).pop();
  const message = first(latest?.message, latest?.text, b.message);
  const profileUrl = first(lead.profile_url, lead.profileUrl, lead.linkedin_url);
  const name = fullName(lead);
  if (!message || !(profileUrl || name)) return { ok: false, invalid: "heyreach reply without a lead or message" };
  const occurredAt = date(latest?.creation_time ?? latest?.createdAt) ?? date(b.timestamp);
  const conversation = first(b.conversation_id, b.conversationId) ?? "";
  const externalRef = first(latest?.id, latest?.message_id) ? `hr:${first(latest?.id, latest?.message_id)}` : `hr:${conversation}:${shortHash(message, occurredAt?.toISOString())}`;
  const campaign = obj(b.campaign);
  return {
    ok: true,
    lead: {
      source: "heyreach",
      externalRef: externalRef.slice(0, 300),
      name: name ?? "LinkedIn lead",
      email: first(lead.email_address, lead.email, lead.enriched_email),
      company: first(lead.company_name, lead.companyName),
      profileUrl,
      message,
      occurredAt,
      engagement: { replied: true, opened: null },
      context: first(campaign.name) ? `Campaign: ${first(campaign.name)}` : null,
    },
  };
}

/* -------------------------------- ManyChat -------------------------------- */

export function fromManyChat(body: unknown): AdapterResult {
  const b = obj(body);
  const subscriber = first(b.subscriber_id, b.user_id, b.id);
  const ig = first(b.ig_username, b.instagram_username)?.replace(/^@/, "") ?? null;
  const message = first(b.message, b.last_input_text, b.text);
  if (!subscriber || !message) return { ok: false, invalid: "manychat request without a subscriber id or message" };
  const occurredAt = date(b.sent_at) ?? date(b.last_interaction);
  const name = first(b.name, b.full_name, [str(b.first_name), str(b.last_name)].filter(Boolean).join(" ")) ?? (ig ? `@${ig}` : "Instagram lead");
  return {
    ok: true,
    lead: {
      source: "manychat",
      // ManyChat sends no message id: subscriber + message + time identifies a delivery.
      externalRef: `mc:${subscriber}:${shortHash(message, occurredAt?.toISOString() ?? first(b.last_interaction))}`,
      name,
      email: first(b.email),
      profileUrl: ig ? `https://www.instagram.com/${ig}` : null,
      message,
      occurredAt,
      engagement: { replied: true, opened: null },
      context: first(b.trigger, b.keyword) ? `Trigger: ${first(b.trigger, b.keyword)}` : null,
    },
  };
}

/* ---------------------------------- Quiz ---------------------------------- */

const QUIZ_FIELDS: { key: keyof QuizAnswers | "name" | "email" | "company" | "message"; label: RegExp }[] = [
  { key: "email", label: /e-?mail/i },
  { key: "monthlyRevenue", label: /revenue/i },
  { key: "typicalClientValue", label: /client value|deal value|average client|client worth/i },
  { key: "startTimeline", label: /start|timeline|\bwhen\b/i },
  { key: "company", label: /company|business name/i },
  { key: "name", label: /\bname\b/i },
  { key: "message", label: /anything else|message|notes?/i },
];

/** Every answered field of a Tally FORM_RESPONSE, with choice ids turned into their words. */
export function tallyFields(body: unknown): { label: string; type: string; value: string }[] {
  return arr(obj(obj(body).data).fields)
    .map(obj)
    .flatMap((f) => {
      const options = arr(f.options).map(obj);
      const value = Array.isArray(f.value) ? (f.value as unknown[]).map((v) => str(options.find((o) => o.id === v)?.text) ?? str(v)).filter(Boolean).join(", ") : str(f.value);
      return value ? [{ label: str(f.label) ?? "", type: str(f.type) ?? "", value }] : [];
    });
}

/** Tally FORM_RESPONSE: fields[] with labels; choice values are option ids. VERIFY labels with a live payload. */
function tallyToQuiz(b: Record<string, unknown>) {
  const data = obj(b.data);
  const out: Record<string, string> = {};
  for (const { label, value } of tallyFields(b)) {
    const match = QUIZ_FIELDS.find((q) => q.label.test(label) && !(q.key in out));
    if (match) out[match.key] = value;
  }
  return { ref: first(data.responseId, data.submissionId, b.eventId), at: first(data.createdAt, b.createdAt), form: first(data.formName), out };
}

export function fromQuiz(body: unknown): AdapterResult {
  const b = obj(body);
  let ref: string | null;
  let at: string | null;
  let form: string | null = null;
  let f: Record<string, string | null>;
  if (str(b.eventType) === "FORM_RESPONSE") {
    const t = tallyToQuiz(b);
    ref = t.ref;
    at = t.at;
    form = t.form;
    f = t.out;
  } else {
    const answers = obj(b.answers);
    ref = first(b.submissionId, b.submission_id, b.id);
    at = first(b.submittedAt, b.submitted_at);
    f = {
      name: first(b.name),
      email: first(b.email),
      company: first(b.company),
      message: first(b.message),
      monthlyRevenue: first(answers.monthlyRevenue, answers.monthly_revenue),
      typicalClientValue: first(answers.typicalClientValue, answers.typical_client_value),
      startTimeline: first(answers.startTimeline, answers.start_timeline),
    };
  }
  const email = f.email ?? null;
  if (!ref || !email) return { ok: false, invalid: "quiz submission without an id or email" };
  const quiz: QuizAnswers = { monthlyRevenue: f.monthlyRevenue ?? null, typicalClientValue: f.typicalClientValue ?? null, startTimeline: f.startTimeline ?? null };
  const lines = [
    "Quiz submission",
    quiz.monthlyRevenue ? `Monthly revenue: ${quiz.monthlyRevenue}` : null,
    quiz.typicalClientValue ? `Typical client value: ${quiz.typicalClientValue}` : null,
    quiz.startTimeline ? `Wants to start: ${quiz.startTimeline}` : null,
    f.message ? `\n${f.message}` : null,
  ].filter(Boolean);
  return {
    ok: true,
    lead: {
      source: "quiz",
      externalRef: `quiz:${ref}`.slice(0, 300),
      name: f.name ?? email.split("@")[0],
      email,
      company: f.company ?? null,
      message: lines.join("\n"),
      occurredAt: date(at),
      engagement: { replied: true, opened: null },
      quiz,
      context: form ? `Form: ${form}` : null,
    },
  };
}

export const ADAPTERS: Record<InboxSource, (body: unknown) => AdapterResult> = {
  smartlead: fromSmartlead,
  heyreach: fromHeyReach,
  manychat: fromManyChat,
  quiz: fromQuiz,
};

export type { NormalisedInbound };
