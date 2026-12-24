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
export function dream100Message(step: StepKey, page: { gap: string | null; firstLine: string | null; url: string; live: boolean; clipUrl?: string | null; firstOpenedAt: Date | null; waiting: boolean } | undefined): string | null {
  if (step === "loom") return DREAM100_FIRST.replace(/\[The gap[^\n]*\]/, (m) => page?.gap ?? m).replace("a finished script, and more.", (m) => (page?.clipUrl ? "a finished script, and a clip we cut from one of your own videos." : m)).replace("[Link]", () => (page?.live ? page.url : "[Link]"));
  if (step !== "loom_followup") return null;
  if (page?.waiting) return DREAM100_OPENED;
  // Opened a while ago: which line fits is the owner's call, from the list below.
  if (page?.firstOpenedAt) return null;
  return DREAM100_UNOPENED.replace("[first line]", () => (page?.firstLine ? `"${page.firstLine}"` : "[first line]"));
}

/**
 * LinkedIn words come from content/sops/linkedin.md. B asks a question, C
 * offers a free script; they swap by day so the two can be compared.
 */
export const LI_MESSAGE = {
  B: "Saw {firm} {detail} and wondered who makes your content. Is it you, or someone on the team?",
  C: "Your post about {detail} would make a good 40-second video. Want me to write the script and send it here? It's free.",
} as const;
export const LI_NO_DETAIL = { B: "[one true, specific thing, like \"just opened a second office\"]", C: "[what their post was about]" } as const;
export const LI_ENGAGED = "Saw you liked the post about {topic}. Is that something you're working on at {firm}, or just passing by?";
export const LI_FOLLOWUPS = ["Hey {name}, how are things going at {firm}?", "Happy to turn one of your posts into a short video script, {name}. It's free, and you can film it or not. Want me to send it here?"] as const;

/** The LinkedIn message for one person. */
export function linkedInMessage(step: StepKey, letter: "B" | "C", p: { detail: string | null; engagedWith: string | null; count: number }): string | null {
  if (step === "li_followup") return LI_FOLLOWUPS[Math.min(p.count, LI_FOLLOWUPS.length - 1)];
  if (step !== "li_message") return null;
  if (p.engagedWith) return LI_ENGAGED.replace("{topic}", () => p.engagedWith!);
  return LI_MESSAGE[letter].replace("{detail}", () => p.detail?.trim() || LI_NO_DETAIL[letter]);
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
      { when: "Yes to the scripts", say: "Great, I'll write them and send them here. Who do you most want watching?" },
      { when: "Interested", say: "Great. Easiest is a 45-minute call where I map out how it would work for {firm}. Would {slots} suit?" },
      { when: "They left a number", say: "Call them now if you can, or at your next free moment. Don't wait for the evening block." },
      { when: "They ask the price", say: "It depends on scope, which I'd rather map out with you than guess. Offer the call. Never put a price in writing." },
      { when: "They go quiet", say: "Next working day: offer a new time. Then every 2 to 3 days with something new." },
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
  linkedin: {
    title: "If they reply",
    rows: [
      { when: "Interested", say: "[Say back what they told you, in one line.] Easiest is a 45-minute call where I show you how it would work for {firm}. Would {slots} suit?" },
      { when: "Yes to the script", say: "Great, I'll send it here today. Who do you most want watching it?" },
      { when: "How much?", say: "Depends on what you need, which is why I don't quote in messages. The call is where I map it out and give you the number. Would {slots} suit?" },
      { when: "Send me info", say: "Sure. So I send the right thing, is it more that you don't have time for video, or that you tried it and nothing came of it?" },
      { when: "Any results?", say: "Not to show you yet, we're new. That's why I'd rather write you a script first, so you can judge the work." },
      { when: "Wrong person", say: "Thanks for telling me. Who would be best to ask?" },
      { when: "Gone quiet", say: "Hey {name}, still want that script? No rush." },
      { when: "Not now", say: "Makes sense. Want me to check back in February?" },
      { when: "Not interested", say: "No problem, thanks for letting me know. All the best with {firm}." },
    ],
    href: "/admin/sops/linkedin",
    hrefLabel: "Open the full guide",
  },
  calls: null,
};

/* ---------------------------------- Calls --------------------------------- */

/** The cold call, from content/sops/cold-calls.md. Say it in your own words; keep the order. */
export const CALL_SCRIPT: { key: string; title: string; say: string[]; tip: string }[] = [
  { key: "name", title: "Their name", say: ["{name}?"], tip: "Then wait. Let them speak first." },
  { key: "open", title: "Why you're calling", say: ["Hi {name}, it's Ilyas from Threadline. We've never spoken, I'm calling out of the blue.", "Can I take 30 seconds to say why, then you tell me if it's worth carrying on?"], tip: "Calm and slow. Then stay silent." },
  { key: "hook", title: "The two problems", say: ["Thanks. We write, direct, edit and post short videos for B2B founders. It's usually worth a chat for one of two reasons.", "Either most new clients come from referrals, so growth is hard to plan. Or you know you should be on video, but it never gets done.", "Which is closer for you?"], tip: "Stay silent until they answer. Then mark which one they picked." },
  { key: "dig", title: "Find out more", say: ["What have you tried so far?", "What happens this year if that stays the same?", "Is it something you want to fix now, or later?"], tip: "One or two of these, using their words. Don't book until they've said a problem out loud." },
  { key: "fit", title: "One check", say: ["How big is the team?"], tip: "Only if you don't know already." },
  { key: "book", title: "Book it", say: ["Worth a proper look. It's 45 minutes, and I'll map out what this would look like for {firm}.", "Is {slots} better?"], tip: "Within three days. Send the invite while they're still on the line." },
  { key: "after", title: "Before you hang up", say: ["I've just sent the invite, can you see it?", "Could you accept it now, so it holds your slot?", "Anything that might get in the way?"], tip: "Then say what you'll send before the call." },
];
export const CALL_ANGLES = [
  { key: "referrals", label: "Referrals" },
  { key: "time", label: "Never gets done" },
  { key: "neither", label: "Neither" },
] as const;

export const CALL_OBJECTIONS: Guide = {
  title: "If they push back",
  rows: [
    { when: "Not interested", say: "Fair enough. Honestly, I'm not sure we could help yet either. Can I ask one thing: where do most of your new clients come from now?" },
    { when: "I'm busy", say: "No problem, I caught you out of the blue. Is tomorrow at [time] better?" },
    { when: "Send me an email", say: "Sure, what's the best address? So it's useful, which of those two matters more?" },
    { when: "We already have someone", say: "Makes sense, you may not need us. Can you see which videos bring in enquiries?" },
    { when: "It's all referrals", say: "That's a strong place to be. When a referral looks you up, what do they find?" },
    { when: "Video isn't for us", say: "I hear that a lot. It's you answering the questions buyers already ask, not dancing. What do they always ask before they sign?" },
    { when: "We tried it", say: "That's common. What did you try, and where did it stall?" },
    { when: "How much?", say: "It depends on what you need, so I'd rather map it out than guess. That's what the call is for." },
    { when: "Just book me in", say: "Happy to. So I don't waste your time, which of those two should we focus on?" },
    { when: "Someone else answers", say: "Hi, it's Ilyas from Threadline. Is {name} around? They're not expecting me." },
    { when: "Voicemail", say: "Hang up. Try a different time of day." },
    { when: "Take me off your list", say: "Of course, I'll do that now. Sorry to have bothered you." },
  ],
  href: "/admin/sops/cold-calls",
  hrefLabel: "Open the full guide",
};
/** Someone who has just replied to an email or message, rung straight back. */
export const CALL_REPLIER = "Hi {name}, it's Ilyas from Threadline. Just got your reply, thought I'd save you the back and forth. Got 30 seconds?";
