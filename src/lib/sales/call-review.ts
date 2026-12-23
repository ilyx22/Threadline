import { z } from "zod";
import { CALL_STAGES, type CallStage } from "@/lib/domain/enums";
import { missingCallStages } from "@/lib/domain/sop";
import { findBannedWords, firstName, mentionsPrice } from "@/lib/inbox/draft-rules";

/**
 * Reviewing a sales call against our own 10 stages. Pure.
 *
 * Whatever the model says, a stage or an objection only survives with a line
 * that is really in the transcript, and a follow-up email only survives with no
 * price in it. What was missed is worked out here, not asked of the model.
 */
export const STAGE_PLAIN: Record<CallStage, { name: string; ask: string }> = {
  open: { name: "Opening", ask: "Start with the plan for the call, then ask why they took it." },
  economics: { name: "What a client is worth", ask: "Ask what one new client is worth, and how many more they could take on." },
  current_state: { name: "How they do it now", ask: "Ask how content gets made today, and who does each part." },
  desired_state: { name: "What they want", ask: "Ask what would need to be true in 90 days for this to have been worth it." },
  constraint: { name: "What's in the way", ask: "Say what you think is stopping them, then ask if that's right." },
  consequence: { name: "What waiting costs", ask: "Ask what happens if nothing changes in the next six months." },
  prescription: { name: "How we'd fix it", ask: "Explain how we'd fix the one thing they told you is in the way." },
  demo: { name: "Showing them", ask: "Show only the part that fixes their problem." },
  commercials: { name: "Price and terms", ask: "Say the price once, clearly, then stop talking." },
  decision: { name: "The decision", ask: "Ask for a yes or a no, then book the next step while they're on the call." },
};

export const reviewResponseSchema = z.object({
  stages: z.array(z.object({ stage: z.string(), quote: z.string() })).max(40).default([]),
  objections: z.array(z.object({ quote: z.string() })).max(30).default([]),
  coaching: z.array(z.object({ stage: z.string(), point: z.string() })).max(12).default([]),
  email: z.string().max(6000).default(""),
});
export type ReviewResponse = z.infer<typeof reviewResponseSchema>;

export type CallReview = {
  stages: { stage: CallStage; quote: string; accepted: boolean }[];
  objections: { quote: string; accepted: boolean }[];
  missed: { stage: CallStage; required: boolean }[];
  coaching: { stage: CallStage; point: string }[];
  email: { text: string; accepted: boolean; replaced: boolean };
  dropped: number;
  withheld: number;
  isDemo: boolean;
};

/** Same words, whatever the spacing, capitals or style of quote marks. */
const plain = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")
    .replace(/[\u2018\u2019\u201b]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Is this really in the transcript? Too short to mean anything counts as no. */
export function isExactQuote(quote: string, transcript: string): boolean {
  const q = plain(quote);
  return q.length >= 12 && q.length <= 600 && plain(transcript).includes(q);
}

const isStage = (s: string): s is CallStage => (CALL_STAGES as readonly string[]).includes(s);

/** What's wrong with a follow-up email. Empty means it can be used. */
export function emailProblems(text: string): string[] {
  const p: string[] = [];
  if (!text.trim()) p.push("it's empty");
  if (mentionsPrice(text) || /\$|£|€/.test(text)) p.push("it mentions price");
  const banned = findBannedWords(text);
  if (banned.length) p.push(`it says ${banned.join(", ")}`);
  if (text.split(/\s+/).length > 250) p.push("it's too long");
  return p;
}

export function fallbackEmail(name: string, points: string[]): string {
  const said = points.slice(0, 3).map((q) => `- "${q}"`);
  return [`Hi ${firstName(name)},`, "", "Thanks for your time today.", ...(said.length ? ["", "Here's what I heard from you:", ...said] : []), "", "I'll follow up on what we agreed: [next step and date].", "", "If I got anything wrong, just reply and tell me.", "", "Ilyas"].join("\n");
}

/** Turn a raw answer into something safe to show the owner. */
export function cleanReview(raw: ReviewResponse, transcript: string, who: { name: string }, extra: { withheld: number; isDemo: boolean }): CallReview {
  let dropped = 0;
  const stages = new Map<CallStage, string>();
  for (const s of raw.stages) {
    if (!isStage(s.stage) || !isExactQuote(s.quote, transcript)) dropped++;
    else if (!stages.has(s.stage)) stages.set(s.stage, s.quote.trim());
  }
  const objections: string[] = [];
  for (const o of raw.objections) {
    if (!isExactQuote(o.quote, transcript)) dropped++;
    else if (!objections.some((x) => plain(x) === plain(o.quote))) objections.push(o.quote.trim());
  }
  const required = new Set(missingCallStages([]));
  const missed = CALL_STAGES.filter((s) => !stages.has(s)).map((stage) => ({ stage, required: required.has(stage) }));
  // Three points, always against our own stages. Fill up from what was missed.
  const coaching: CallReview["coaching"] = [];
  for (const c of raw.coaching) if (coaching.length < 3 && isStage(c.stage) && c.point.trim() && !coaching.some((x) => x.stage === c.stage)) coaching.push({ stage: c.stage, point: c.point.trim().slice(0, 300) });
  for (const m of [...missed].sort((a, b) => Number(b.required) - Number(a.required))) if (coaching.length < 3 && !coaching.some((x) => x.stage === m.stage)) coaching.push({ stage: m.stage, point: STAGE_PLAIN[m.stage].ask });
  const ok = emailProblems(raw.email).length === 0;
  const said = [stages.get("constraint"), stages.get("desired_state")].filter((q): q is string => Boolean(q) && emailProblems(q!).length === 0);
  return {
    stages: CALL_STAGES.filter((s) => stages.has(s)).map((stage) => ({ stage, quote: stages.get(stage)!, accepted: false })),
    objections: objections.slice(0, 8).map((quote) => ({ quote, accepted: false })),
    missed,
    coaching,
    email: { text: ok ? raw.email.trim() : fallbackEmail(who.name, said), accepted: false, replaced: !ok },
    dropped,
    ...extra,
  };
}

/* ------------------------------- Without AI ------------------------------- */

const CUES: Record<CallStage, RegExp> = {
  open: /\b(agenda|plan for (this|the|today)|what made you|why did you (book|take)|thanks for (joining|making))\b/i,
  economics: /\b(worth to you|average (client|deal|contract)|new clients? a month|deal size|lifetime|capacity|take on)\b/i,
  current_state: /\b(right now|at the moment|currently|today we|who (writes|films|edits|posts)|we post)\b/i,
  desired_state: /\b(90 days|six months|ideal(ly)?|would love|want to (be|get|have)|goal)\b/i,
  constraint: /\b(biggest (problem|challenge|issue)|bottleneck|stopping you|in the way|struggle|don't have (the )?time)\b/i,
  consequence: /\b(if nothing changes|cost(ing)? you|keep(s)? going like this|what happens if|losing)\b/i,
  prescription: /\b(how we('d| would)|what we('d| would) do|we write|we film|we direct|we handle)\b/i,
  demo: /\b(share my screen|show you|let me show|can you see)\b/i,
  commercials: /\b(a month|up front|upfront|contract|agreement|minimum|refund)\b/i,
  decision: /\b(shall we|ready to|let's do it|next step|get started|sign|think about it|talk to my)\b/i,
};
const OBJECTION = /\b(expensive|too much|not sure|think about it|talk to my (wife|husband|partner|co-?founder|business partner)|already (have|tried)|didn't work|no time|don't have time|not the right time|worried|concern(ed)?|send me (some|more) info)\b/i;

/** Simple word matching, used when there is no AI key. Finds lines; never writes any. */
export function reviewByWords(transcript: string): ReviewResponse {
  const lines = transcript.split(/\r?\n|(?<=[.?!])\s+(?=[A-Z])/).map((l) => l.trim().replace(/^(\[?\d{1,2}:\d{2}(:\d{2})?\]?\s*)?([A-Z][\w .'-]{0,30}:\s*)?/, "").trim()).filter((l) => l.length >= 12 && l.length <= 400);
  return {
    stages: CALL_STAGES.flatMap((stage) => {
      const quote = lines.find((l) => CUES[stage].test(l));
      return quote ? [{ stage, quote }] : [];
    }),
    objections: lines.filter((l) => OBJECTION.test(l)).slice(0, 8).map((quote) => ({ quote })),
    coaching: [],
    email: "",
  };
}
