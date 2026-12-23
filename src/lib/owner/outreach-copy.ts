import { OPENERS, firstName } from "./ig-batch";
import type { MethodKey, StepKey } from "./outreach";

/**
 * Approved words for each step. Instagram comes from the guide
 * (content/sops/instagram-dms-email-replies.md); outreach-copy.test.ts checks
 * every line is still in it, so the two can't drift apart. A step with no
 * approved script says so on the page: nothing is made up here.
 */
export const IG_NUDGES = {
  ig_nudge_1: "Hey {name}, just bumping this in case it got buried. Still happy to write that script for {firm}.",
  ig_nudge_2: "Last one from me, {name}. If video's on your list this year, say the word and I'll write it.",
} as const;

export const IG_SCRIPT_SENT = "Here it is. If you want, I can show you how we'd run this every week so you only spend about an hour filming. It's a call where I map out your first month. Want the link?";

export const IG_REPLIES = {
  yes: "Great. So I make it relevant, what does {firm} mainly sell, and who's the ideal client?",
  after_q1: "Got it. Roughly how many new clients a month now, and where do most come from: referrals, ads, something else?",
  after_q2: "Last one. Have you tried video before, or is it mainly time that stops you?",
  price: "Depends on what you need, which is why I don't quote in DMs. The call is where I map it out and give you the number. Want the link?",
  not_now: "Totally fair. That's actually the problem we fix: about an hour a month of your time. Want me to check back in February?",
  no: "No problem, thanks for letting me know. All the best with {firm}.",
} as const;

export function fillCopy(template: string, p: { name: string; firm: string }): string {
  return template.replace(/\{name\}/g, firstName(p.name)).replace(/\{firm\}/g, p.firm.trim() || "your firm");
}

/** The words for a step, or null when no script has been approved yet. */
export function stepCopy(step: StepKey, opener: "B" | "C"): string | null {
  switch (step) {
    case "ig_opener":
      return OPENERS[opener];
    case "ig_nudge_1":
    case "ig_nudge_2":
      return IG_NUDGES[step];
    case "ig_script":
      return IG_SCRIPT_SENT;
    default:
      return null;
  }
}

export type Guide = { title: string; rows: { when: string; say: string }[]; href?: string; hrefLabel?: string };

/** "If they reply", per method. Null where nothing has been written yet. */
export const GUIDES: Record<MethodKey, Guide | null> = {
  instagram: {
    title: "If they reply",
    rows: [
      { when: "Yes", say: IG_REPLIES.yes },
      { when: "They answer that", say: IG_REPLIES.after_q1 },
      { when: "And that", say: IG_REPLIES.after_q2 },
      { when: "How much?", say: IG_REPLIES.price },
      { when: "Not now", say: IG_REPLIES.not_now },
      { when: "Not interested", say: IG_REPLIES.no },
    ],
    href: "/admin/sops/instagram-dms-email-replies",
    hrefLabel: "Open the full guide",
  },
  email: {
    title: "How to answer",
    rows: [
      { when: "They left a number", say: "Call them in that day's 17:30 to 19:30 block." },
      { when: "They ask the price", say: "It depends on scope, which I'd rather map out with you than guess. Offer the call. Never put a price in writing." },
      { when: "They go quiet", say: "Follow up every 2 to 3 days with something new each time." },
    ],
    href: "/admin/sops/instagram-dms-email-replies",
    hrefLabel: "Open the full guide",
  },
  dream100: null,
  linkedin: null,
  calls: null,
};
