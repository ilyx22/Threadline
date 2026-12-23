import { zonedTime } from "@/lib/inbox/availability";

/**
 * The first week, step by step, from the week-one plan (19 and 21 December 2026).
 * Pure: dates in, dated steps out. Messages are words to copy; nothing sends them.
 */
export const WEEK_ONE = "week_one";

export const PAYMENTS = {
  upfront: { label: "6 months up front, $19,125", periodFeeMinor: 318_750 },
  half: { label: "Half now, half on day 30, $10,750 each", periodFeeMinor: 358_333 },
  monthly: { label: "Monthly, $3,750 today", periodFeeMinor: 375_000 },
  start: { label: "$1,000 today, $2,750 on day 7", periodFeeMinor: 375_000 },
} as const;
export type Payment = keyof typeof PAYMENTS;

export const TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

export type WeekOneInput = { wonAt: Date; setupCallAt: Date; sessionAt: Date; payment: Payment; timeZone: string };
export type Who = "you" | "client";
export type Step = { key: string; who: Who; title: string; how: string; due: Date; minutes: number; kind: string };

const ymd = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(d);
const shift = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const clamp = (day: string, lo: string, hi: string) => (day < lo ? lo : day > hi ? hi : day);
const earlier = (a: Date, b: Date) => (a < b ? a : b);

/** Dates that everything else hangs off, as days in the client's own time zone. */
export function keyDays(i: Pick<WeekOneInput, "wonAt" | "setupCallAt" | "sessionAt" | "timeZone">) {
  const won = ymd(i.wonAt, i.timeZone);
  const setup = ymd(i.setupCallAt, i.timeZone);
  const session = ymd(i.sessionAt, i.timeZone);
  return { won, setup, session, refund: shift(setup, 7) };
}

/** What is wrong with the two dates, in plain words, or null. */
export function dateProblem(i: Pick<WeekOneInput, "wonAt" | "setupCallAt" | "sessionAt" | "timeZone">): string | null {
  const d = keyDays(i);
  if (d.setup < d.won) return "The setup call can't be before the day they said yes.";
  if (d.session <= d.setup) return "Film at least one day after the setup call, so there's time to write the scripts.";
  if (d.session > shift(d.setup, 6)) return "Film within 6 days of the setup call. The first finished video is due by day 7, the last day they can ask for a refund.";
  return null;
}

export function weekOneSteps(i: WeekOneInput): Step[] {
  const d = keyDays(i);
  const at = (day: string, hour = 17) => {
    const [y, m, dd] = day.split("-").map(Number);
    return zonedTime(y, m, dd, hour, 0, i.timeZone);
  };
  const beforeSetup = clamp(shift(d.setup, -1), d.won, d.setup);
  const beforeSession = clamp(shift(d.session, -1), d.setup, d.session);
  const afterSession = clamp(shift(d.session, 1), d.session, d.refund);
  // Due an hour after they said yes, never a time that had already gone.
  const soon = new Date(i.wonAt.getTime() + 60 * 60_000);
  // Steps before the setup call are never due after it.
  const ahead = (day: string) => earlier(new Date(Math.max(at(day).getTime(), soon.getTime())), i.setupCallAt);
  const s = (key: string, who: Who, title: string, how: string, due: Date, minutes: number, kind = "ops"): Step => ({ key, who, title, how, due, minutes, kind });
  const you: Step[] = [
    s("note", "you", "Write the hand-off note", "Fill in the note on this page while the call is fresh: their words, their worries and anything you promised.", soon, 10),
    s("slack", "you", "Set up their Slack channel", "Create #firstname-company, post the welcome, then pin the 10-day plan. Invite them only once both are up, so they never walk into an empty room.", soon, 5),
    s("email", "you", "Send the welcome email", "From your own address. Add two or three personal details from the call before you send it.", soon, 5),
    s("kit", "you", "Order their filming kit", "Order the saved cart to their address with a short gift note. Write down the arrival date and what it cost.", soon, 5),
    s("login", "you", "Send their Threadline login", "Press the button on this page. It emails them a link to choose a password.", soon, 1),
    s("check12", "you", "Check they're in", "In Slack? Setup call in both calendars? Form started? Kit arriving in time? If they haven't joined Slack after a day, text them. After two days, call.", earlier(new Date(i.wonAt.getTime() + 12 * 3_600_000), i.setupCallAt), 2),
    s("profiles", "you", "Review their accounts", "Three things to stop posting, bio fixes and which old posts to hide. Save today's follower and view counts. No accounts yet? Check names are free and write the bios instead.", ahead(clamp(shift(d.won, 1), d.won, d.setup)), 45),
    s("remind", "you", "Remind them about the form", "Only if it isn't finished. If it's still empty on the call, fill it in together in the first 5 minutes.", ahead(beforeSetup), 2),
    s("setup", "you", "Setup call, 60 minutes", "Kit and a 2 minute test (15 min). Check all 5 accounts and connect posting (25 min). Buyer questions, themes, first 10 hooks (15 min). Tell them their 7 days start today. Then start their agreement in Clients.", i.setupCallAt, 60),
    s("strategy", "you", "Finish the strategy, free guide and quiz", "Who we're speaking to, the questions they ask, the first 10 hooks, the free guide idea and tracked links.", at(clamp(shift(d.setup, 2), d.setup, beforeSession)), 90),
    s("scripts", "you", "Send the first scripts to approve", "12 to 15 scripts plus 2 or 3 spares, in their buyers' own words. Put them on the approval page, not in chat.", at(clamp(shift(d.session, -2), d.setup, beforeSession)), 120),
    s("testreply", "you", "Reply to their test video", "Within the hour, with up to 3 fixes. Compare it with the picture from the setup call.", at(beforeSession), 10),
    s("session", "you", "Film together, about 2 hours", "Direct them live. The files must be uploaded before the call ends.", i.sessionAt, 120),
    s("firstvideo", "you", "Send the first finished video", "Edit it, check it, then put it on their approval page with the watermark on. The rest follow within 48 hours.", at(afterSession, 20), 60),
    s("review", "you", "Ask for an honest review", "Ask every client, happy or not. Nothing offered in return.", at(d.refund, 11), 2),
    s("refund", "you", "Their 7 days end today", "If they ask for their money back: offer a 10 minute call, refund today minus the kit, remove our access and write down why. If we move a date, this moves too.", at(d.refund), 5),
    s("posting", "you", "Start posting", "Once their payment is in, take the watermark off and queue the approved videos. Book the second filming session for about two weeks after the first.", at(shift(d.refund, 2)), 30),
  ];
  if (i.payment === "start") you.push(s("charge5", "you", "Check the day 7 payment reminder went out", "They pay $2,750 on day 7, the same day their refund window ends. They should hear it from us two days before.", at(shift(d.refund, -2)), 2));
  if (i.payment === "half") you.push(s("half27", "you", "Check the second payment reminder went out", "The second $10,750 is due on day 30. They should hear it from us three days before.", at(shift(d.won, 27)), 2));
  const client: Step[] = [
    s("c_slack", "client", "Join your Slack channel", "It's where you reach Ilyas. Your plan for the next 10 days is pinned at the top.", ahead(clamp(shift(d.won, 1), d.won, d.setup)), 1, "decide"),
    s("c_form", "client", "Tell us about your business", "A few short questions, so your videos sound like you. It saves as you go.", ahead(beforeSetup), 10, "decide"),
    s("c_accounts", "client", "Set up your accounts", "Tell us which of the 5 accounts you already have. We'll sort out the rest together on our call.", ahead(beforeSetup), 15, "decide"),
    s("c_test", "client", "Send a 30 second test video", "Stand where you'll film and say what you do. It doesn't need to be good. We'll check the light and sound and tell you what to change.", at(beforeSession), 5, "record"),
    s("c_scripts", "client", "Read your first scripts", "Read each one out loud. Change anything that doesn't sound like you.", at(beforeSession, 20), 20, "approve"),
    s("c_session", "client", "Film together", "Ilyas will be on the call and tell you what to do. Wear something plain.", i.sessionAt, 120, "record"),
    s("c_video", "client", "Watch your first finished video", "Tell us if you'd change anything. Nothing is posted until you say yes.", at(d.refund, 20), 5, "approve"),
  ];
  const order = (a: Step, b: Step) => a.due.getTime() - b.due.getTime();
  return [...you.sort(order), ...client.sort(order)];
}

/* -------------------------------- Messages -------------------------------- */

const long = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(d);
export const dayLabel = (day: string) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${day}T12:00:00Z`));

export type Message = { label: string; text: string };

/** Words to copy for a step. Anything still to fill in is in [square brackets]. */
export function messagesFor(key: string, c: { firstName: string; kitAddress: string | null } & Pick<WeekOneInput, "wonAt" | "setupCallAt" | "sessionAt" | "timeZone">): Message[] {
  const d = keyDays(c);
  const setup = long(c.setupCallAt, c.timeZone);
  const session = long(c.sessionAt, c.timeZone);
  const refund = dayLabel(d.refund);
  const plan = [
    `Setup call: ${setup}`,
    `30 second test video: ${dayLabel(shift(d.session, -1))}`,
    `We film together: ${session}`,
    `Your first finished video: by ${refund}`,
    `First posts go out: ${dayLabel(shift(d.refund, 1))} to ${dayLabel(shift(d.refund, 3))}`,
  ].join("\n");
  const money = `If it isn't right for you by ${refund}, you get your money back, minus the filming kit, which you keep.`;
  if (key === "slack")
    return [
      { label: "Welcome message", text: `Welcome, ${c.firstName}. [One personal detail from the call.]\nThis channel is you and me. Reply here any time, I answer within one working day.\nEverything for the next 10 days is pinned below.` },
      { label: "Pinned plan", text: `Your first 10 days\n\n${plan}\n\n${money}` },
    ];
  if (key === "email")
    return [
      { label: "Subject", text: `${c.firstName}, your next 10 days with Threadline` },
      {
        label: "Email",
        text: [
          `Hi ${c.firstName},`,
          "[Two or three personal details from the call.]",
          `Our setup call is ${setup}. The invite is in your calendar. You'll talk to me on every call until your first videos are live.`,
          "Before then:\n1. Join Slack. Your plan for the next 10 days is pinned there. 1 minute: [Slack link]\n2. Fill in the form. 10 minutes: [form link]\n3. Tell us which accounts you have. 15 minutes: [accounts link]",
          `The next 10 days:\n${plan}`,
          money,
          `Your kit is shipping to ${c.kitAddress ?? "[their address]"}. Reply if that's wrong.`,
          "One job for today: join Slack and fill in the form. That's it.",
          "Ilyas",
        ].join("\n\n"),
      },
    ];
  if (key === "remind") return [{ label: "Slack message", text: `Hi ${c.firstName}, we talk on ${setup}. Could you finish the short form before then? It takes about 10 minutes: [form link]` }];
  if (key === "review")
    return [{ label: "Review message", text: `Hi ${c.firstName}, Ilyas here. I ask every client this around now: would you leave an honest review of how it's gone so far? Google: [Google link] Trustpilot: [Trustpilot link]. Whatever you really think is what I want. No pressure.` }];
  return [];
}
