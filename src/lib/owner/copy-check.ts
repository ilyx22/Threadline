import { findBannedWords, mentionsPrice } from "@/lib/inbox/draft-rules";

/**
 * Checks words before they go out. Plain rules, no AI, nothing saved or sent.
 * A clean result means no rule was broken, not that the message is good.
 */
export const COPY_KINDS = {
  first: { label: "First message", maxWords: 60, links: false },
  reply: { label: "Reply or follow-up", maxWords: 100, links: true },
  email: { label: "Email", maxWords: 140, links: true },
  post: { label: "Post or video script", maxWords: 300, links: true },
} as const;
export type CopyKind = keyof typeof COPY_KINDS;

export type CopyProblem = { rule: string; found: string | null; fix: string };

const LINK = /https?:\/\/\S+|\bwww\.\S+|\b[a-z0-9-]+\.(com|co|io|net|org|ai|me|link|page|app)(\/\S*)?\b/i;
// We have no client results yet, so anything that sounds like one is not true.
const CLAIMS = [
  /\b(our|my) (other )?(clients?|customers?)\b[^.!?\n]{0,60}/i,
  /\b(we|i)('ve| have)? (helped|got|grew|grown|took|scaled)\b[^.!?\n]{0,60}/i,
  /\b(a|one|another|recent) client of (ours|mine)\b[^.!?\n]{0,60}/i,
  /\bcase stud(y|ies)\b/i,
  /\btestimonials?\b/i,
  /\b(proven|track record)\b[^.!?\n]{0,40}/i,
  /\b(added|generated|booked|made|earned) (over )?[$£€]?\d[\d,.]*\s?(k|m|million|calls|leads|clients)?\b[^.!?\n]{0,30}/i,
];
const cut = (s: string) => (s.length > 80 ? `${s.slice(0, 77)}...` : s).trim();

export function checkCopy(text: string, kind: CopyKind): CopyProblem[] {
  const t = text.trim();
  if (!t) return [];
  const k = COPY_KINDS[kind];
  const out: CopyProblem[] = [];
  const banned: string[] = [...findBannedWords(t)];
  if (/\bcontent at scale\b/i.test(t)) banned.push("content at scale");
  for (const w of banned) out.push({ rule: "A word we don't use", found: w, fix: "Say it in plain words." });
  if (/\bcycles?\b/i.test(t)) out.push({ rule: "A word we don't use", found: "cycle", fix: "Say month." });
  if (mentionsPrice(t)) out.push({ rule: "It sounds like a price", found: null, fix: "Never put a price in writing. Say it on the call." });
  for (const c of CLAIMS) {
    const m = c.exec(t);
    if (m) {
      out.push({ rule: "It sounds like a client result", found: cut(m[0]), fix: "We don't have client results to share yet. Take it out." });
      break;
    }
  }
  const link = LINK.exec(t);
  if (link && !k.links) out.push({ rule: "There's a link in it", found: cut(link[0]), fix: "No links in a first message. Wait until they reply." });
  if (/\u2014/.test(t)) out.push({ rule: "There's a long dash in it", found: "\u2014", fix: "Use a full stop or a comma." });
  const gap = /\{[^}\n]{1,40}\}|\[[^\]\n]{1,60}\]/.exec(t);
  if (gap) out.push({ rule: "There's a blank to fill in", found: gap[0], fix: "Fill it in before you send." });
  const words = wordCount(t);
  if (words > k.maxWords) out.push({ rule: "It's too long", found: `${words} words`, fix: `Cut it to ${k.maxWords} or fewer.` });
  return out;
}

export const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
