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

export const IG_SCRIPT_SENT = "Here it is. If you want, I can show you how we'd run this for you. You film twice a month and we direct you live. It's a call where I map out your first month. Want the link?";

export const IG_REPLIES = {
  yes: "Great. So I make it relevant, what does {firm} mainly sell, and who's the ideal client?",
  after_q1: "Got it. Roughly how many new clients a month now, and where do most come from: referrals, ads, something else?",
  after_q2: "Last one. Have you tried video before, or is it mainly time that stops you?",
  price: "Depends on what you need, which is why I don't quote in DMs. The call is where I map it out and give you the number. Want the link?",
  not_now: "Totally fair. That's actually the problem we fix: you film twice a month and we do the rest. Want me to check back in February?",
  no: "No problem, thanks for letting me know. All the best with {firm}.",
} as const;

/**
 * Dream 100 words come from content/sops/dream-100-page-and-messages.md.
 * [Square brackets] are filled in by hand for each person.
 */
export const DREAM100_FIRST = `Was looking through {firm}'s content and noticed a couple of things.

[The gap, in one line: "You explain ... better than most, but it's all stuck in long episodes."]

So I did the work for you, {name}. It's a full short video plan made just for {firm}: strategy, 12 weeks of videos, a finished script, and more.

[Link]`;

/** The two lines the Dream 100 page chooses by itself: before they open it, and straight after. */
export const DREAM100_UNOPENED = "No rush on this, {name}. If you only look at one bit, make it the first line of the script: [first line]";
export const DREAM100_OPENED = "Saw you checked out your package, {name}. (Added a quick video for you below too.) What did you think? We'd be happy to make your next video free. If it's not for you, no worries, just let us know.";

/** The message for a Dream 100 person, from what their page says. Anything still in [brackets] is filled in by hand. */
export function dream100Message(step: StepKey, page: { gap: string | null; firstLine: string | null; url: string; live: boolean; firstOpenedAt: Date | null; waiting: boolean } | undefined): string | null {
  if (step === "loom") return DREAM100_FIRST.replace(/\[The gap[^\n]*\]/, (m) => page?.gap ?? m).replace("[Link]", () => (page?.live ? page.url : "[Link]"));
  if (step !== "loom_followup") return null;
  if (page?.waiting) return DREAM100_OPENED;
  // Opened a while ago: which line fits is the owner's call, from the list below.
  if (page?.firstOpenedAt) return null;
  return DREAM100_UNOPENED.replace("[first line]", () => (page?.firstLine ? `"${page.firstLine}"` : "[first line]"));
}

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
    case "loom":
      return DREAM100_FIRST;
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
  dream100: {
    title: "What to say next",
    rows: [
      { when: "Not opened yet", say: DREAM100_UNOPENED },
      { when: "Just opened it", say: DREAM100_OPENED },
      { when: "Opened, gone quiet", say: "{name} opened the package we made, but won't tell us if they want a free video?! All jokes aside, are you completely against giving it a shot?" },
      { when: "Still quiet", say: "Your package: opened. Your reaction: unknown. Free video: still available. What's the verdict, {name}?" },
      { when: "Interested", say: "Awesome. Just let me know your best date, time and time zone and I'll book it in. Or here's my calendar: [link]" },
      { when: "Doesn't like it", say: "No worries. Can we hop on a quick 5-minute call to see what you want changed? It's 95% done." },
      { when: "Someone else replies", say: "I made this for [founder]. Could you pass it on, or is there a better way to reach them?" },
      { when: "How much?", say: "Depends on what you need, which is why I don't quote in messages. The call is where I map it out and give you the number. Want the link?" },
      { when: "Not interested", say: "No problem, thanks for letting me know. All the best with {firm}." },
    ],
    href: "/admin/sops/dream-100-page-and-messages",
    hrefLabel: "Open the full guide",
  },
  linkedin: null,
  calls: null,
};
