import type { InboxCategory, InboxSource } from "./types";

/**
 * Rule classifier. Used as the demo provider's answer and as the fallback
 * when a live classification fails. Ordered: the first rule that matches
 * wins, so "not interested, remove me" is an unsubscribe and "not interested"
 * is an objection, never "interested".
 */
const RULES: { category: InboxCategory; pattern: RegExp; reason: string }[] = [
  { category: "unsubscribe", pattern: /\bunsubscribe\b|\bremove me\b|take me off|stop (emailing|messaging|contacting)|\bopt(-| )?out\b|do not (contact|email|message)|don'?t (contact|email|message) me|^\s*stop\s*\.?\s*$/i, reason: "asks to stop" },
  { category: "out_of_office", pattern: /out of (the )?office|\bon (annual |parental |maternity |paternity )?leave\b|\bon (vacation|holiday)\b|auto(matic)?[- ]?reply|away until|limited access to (my )?email|returning on|back in the office/i, reason: "automatic away reply" },
  { category: "spam", pattern: /guest post|backlinks?\b|\bseo (services|package)|crypto|bitcoin|forex|\bloan offer|you(?:'ve| have) won|\bwinner\b|click here to claim|web ?design services|we can (rank|get you to page)/i, reason: "unsolicited pitch" },
  { category: "objection", pattern: /\bnot interested\b|no,? thanks?\b|not for (us|me)|too expensive|\bno budget\b|can'?t afford|already (have|work with|use)|we (have )?tried|doesn'?t work for|don'?t need|not a fit|not convinced|sounds like a scam/i, reason: "pushes back" },
  { category: "not_now", pattern: /\bnot (right )?now\b|maybe later|\bnext (quarter|year|month)\b|circle back|reach out (again )?(in|later|next)|not a priority|bad timing|timing (isn'?t|is not) right|too busy|in a (few|couple of) (weeks|months)|after (the )?(holidays|new year|christmas)|check back/i, reason: "timing" },
  { category: "interested", pattern: /\binterested\b|let'?s (talk|chat|speak|do it)|sounds (good|great|interesting)|\bbook\b|\bschedul|\bcall\b|keen|tell me more|send (me )?(more|info|details|over)|yes please|happy to (chat|talk|hop)|when are you free|\bavailable\b|i'?m in\b|love to (hear|learn|chat)/i, reason: "wants to talk" },
  { category: "question", pattern: /\?|\bhow (does|do|much|long)\b|\bwhat (is|are|does|do)\b|\bcan you\b|\bdo you\b|\bwho (is|are)\b/i, reason: "asks a question" },
];

export type RuleClassification = { category: InboxCategory; confidence: number; reason: string };

export function classifyByRules(text: string, opts: { source?: InboxSource } = {}): RuleClassification {
  const body = text.trim();
  // A quiz submission with no free text is a request to hear more.
  if (opts.source === "quiz") {
    const free = body.replace(/^Quiz submission[\s\S]*?(\n\n|$)/, "").trim();
    if (!free) return { category: "interested", confidence: 0.6, reason: "completed the quiz" };
  }
  if (!body) return { category: "question", confidence: 0.2, reason: "no message text" };
  for (const r of RULES) if (r.pattern.test(body)) return { category: r.category, confidence: 0.6, reason: r.reason };
  return { category: "question", confidence: 0.3, reason: "no clear signal; treated as a question" };
}
