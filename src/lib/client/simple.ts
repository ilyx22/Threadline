/** Dates and words for the client pages: US style, in the client's own time zone. Pure. */
export const dayAndTime = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
export const shortDay = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(d);
export const count = (n: number) => new Intl.NumberFormat("en-US").format(n);
export const plural = (n: number, one: string, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
export const PLACE: Record<string, string> = { linkedin: "LinkedIn", instagram: "Instagram", youtube_shorts: "YouTube", youtube: "YouTube", tiktok: "TikTok", facebook: "Facebook", x: "X" };

/** The five accounts we post to. */
export const ACCOUNTS = [["linkedin", "LinkedIn"], ["instagram", "Instagram"], ["youtube", "YouTube"], ["tiktok", "TikTok"], ["facebook", "Facebook page"]] as const;

/** What the client can press when a video isn't right. */
export const VIDEO_REASONS = ["Something I said is wrong", "I don't like how I look", "It doesn't sound like me"] as const;
export const SCRIPT_REASONS = ["Something in it is wrong", "It doesn't sound like me", "I don't want to say this"] as const;

export function weekTitle(first: string, left: number): string {
  if (left === 0) return `You're ready, ${first}.`;
  return `Hi ${first}. ${left === 1 ? "One step" : `${["", "", "Two", "Three", "Four"][left] ?? left} steps`} left.`;
}
