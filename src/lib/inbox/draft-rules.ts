import type { CallSlot } from "./availability";
import type { InboxCategory } from "./types";

/**
 * Rules every drafted reply must pass, whoever wrote it, and the template
 * draft used by the demo provider and whenever a model's draft breaks a rule.
 */

export const BANNED_WORDS = ["viral", "10x", "guaranteed", "AI-powered", "unlock", "leverage", "revolutionise", "synergy", "cutting-edge", "game-changing", "supercharge"] as const;

const BANNED_PATTERNS: { word: (typeof BANNED_WORDS)[number]; pattern: RegExp }[] = [
  { word: "viral", pattern: /\bviral(ly|ity)?\b|\bgo(ing|es)? viral\b/i },
  { word: "10x", pattern: /\b10\s?x\b|\bten\s?x\b/i },
  { word: "guaranteed", pattern: /\bguarantee(d|s)?\b/i },
  { word: "AI-powered", pattern: /\bAI[\s-]?powered\b/i },
  { word: "unlock", pattern: /\bunlock(s|ed|ing)?\b/i },
  { word: "leverage", pattern: /\bleverag(e|es|ed|ing)\b/i },
  { word: "revolutionise", pattern: /\brevolutioni[sz](e|es|ed|ing)\b/i },
  { word: "synergy", pattern: /\bsynerg(y|ies|istic)\b/i },
  { word: "cutting-edge", pattern: /\bcutting[\s-]?edge\b/i },
  { word: "game-changing", pattern: /\bgame[\s-]?chang(ing|er)\b/i },
  { word: "supercharge", pattern: /\bsupercharg(e|es|ed|ing)\b/i },
];

/** Anything that reads as a price: currency amounts, "pricing", "cost", "fee", "per month", "retainer". */
const PRICE = /[£$€]\s?\d|\d\s?(k|K)\b(?![a-z])|\b\d[\d,.]*\s?(usd|gbp|eur|dollars|pounds)\b|\bpric(e|es|ed|ing)\b|\bcosts?\b|\bfees?\b|\bper (month|week|year)\b|\/\s?mo(nth)?\b|\bretainer\b|\brates?\b/i;

export function findBannedWords(text: string) {
  return BANNED_PATTERNS.filter((b) => b.pattern.test(text)).map((b) => b.word);
}

export function mentionsPrice(text: string) {
  return PRICE.test(text);
}

const MAX_WORDS = 140;

/** Problems with a draft; an empty list means it may be shown to the owner. */
export function checkDraft(text: string, slots: CallSlot[]) {
  const problems: string[] = [];
  const banned = findBannedWords(text);
  if (banned.length) problems.push(`uses banned words: ${banned.join(", ")}`);
  if (mentionsPrice(text)) problems.push("mentions price");
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words > MAX_WORDS) problems.push(`too long (${words} words)`);
  const offered = slots.filter((s) => text.includes(s.label)).length;
  if (offered < Math.min(2, slots.length)) problems.push("does not offer at least two of the proposed call times");
  return problems;
}

export const firstName = (name: string) => {
  const n = name.trim().replace(/^@/, "").split(/\s+/)[0] ?? "";
  return n && /^[\p{L}'-]+$/u.test(n) ? n : "there";
};

/** The template reply: short, first person, two or three call times, no price. */
export function composeTemplateDraft(input: { name: string; category: InboxCategory; slots: CallSlot[]; signOff?: string | null }) {
  const opener =
    input.category === "question"
      ? "Good question. It's easier to answer properly on a short call where I can hear how you work now."
      : "Thanks for getting back to me. Happy to walk you through how it would work for you.";
  const times = input.slots.map((s) => `- ${s.label}`).join("\n");
  return [
    `Hi ${firstName(input.name)},`,
    "",
    opener,
    "",
    "Would one of these suit for a call?",
    times,
    "",
    "If none of them work, send me a time that does.",
    ...(input.signOff ? ["", input.signOff] : []),
  ].join("\n");
}
