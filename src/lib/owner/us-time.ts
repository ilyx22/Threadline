/**
 * When a person in a US state can be called. Pure, tested in us-time.test.ts.
 * Calls stay inside 8am to 6pm their time on weekdays, well within the 8am to
 * 9pm the federal rule allows. States with two time zones must pass in both.
 */
const E = "America/New_York", C = "America/Chicago", M = "America/Denver", P = "America/Los_Angeles";
const ZONES: Record<string, string[]> = {
  CT: [E], DE: [E], DC: [E], GA: [E], ME: [E], MD: [E], MA: [E], NH: [E], NJ: [E], NY: [E], NC: [E], OH: [E], PA: [E], RI: [E], SC: [E], VT: [E], VA: [E], WV: [E],
  FL: [E, C], IN: [E, C], KY: [E, C], MI: [E, C], TN: [C, E],
  AL: [C], AR: [C], IL: [C], IA: [C], LA: [C], MN: [C], MS: [C], MO: [C], OK: [C], WI: [C],
  KS: [C, M], NE: [C, M], ND: [C, M], SD: [C, M], TX: [C, M],
  CO: [M], MT: [M], NM: [M], UT: [M], WY: [M], ID: [M, P], AZ: ["America/Phoenix"],
  CA: [P], NV: [P], WA: [P], OR: [P, M], AK: ["America/Anchorage"], HI: ["Pacific/Honolulu"],
};
/** States our notes say have stricter rules on sales calls. Check them before dialling. */
const STRICTER = new Set(["FL", "OK", "WA", "MD"]);

export const isUsState = (s: string) => Object.hasOwn(ZONES, s);
export const zoneOf = (state: string | null | undefined): string | null => (state ? (ZONES[state]?.[0] ?? null) : null);

function clock(at: Date, zone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((p) => [p.type, p.value]));
  return { hour: Number(parts.hour) + Number(parts.minute) / 60, weekend: parts.weekday === "Sat" || parts.weekday === "Sun" };
}

export function theirTime(at: Date, state: string | null | undefined): string | null {
  const z = zoneOf(state);
  return z ? new Intl.DateTimeFormat("en-US", { timeZone: z, hour: "numeric", minute: "2-digit" }).format(at) : null;
}

export type Callable = "now" | "early" | "late" | "weekend" | "unknown";

export function callable(at: Date, state: string | null | undefined): Callable {
  const zones = state ? ZONES[state] : undefined;
  if (!zones) return "unknown";
  const cs = zones.map((z) => clock(at, z));
  if (cs.some((c) => c.weekend)) return "weekend";
  if (cs.some((c) => c.hour < 8)) return "early";
  return cs.some((c) => c.hour >= 18) ? "late" : "now";
}

/** Inside 8am to 9pm their time, any day: the outer limit even when they asked for the call. */
export function allowedByLaw(at: Date, state: string | null | undefined): boolean {
  const zones = state ? ZONES[state] : undefined;
  return !zones || zones.every((z) => {
    const h = clock(at, z).hour;
    return h >= 8 && h < 21;
  });
}

/** 0 is the best time to call them. Mornings and the end of the day beat midday (cold call lessons 14 and 15). */
export function callRank(at: Date, state: string | null | undefined): number {
  const c = callable(at, state);
  if (c === "unknown") return 3;
  if (c !== "now") return 4;
  const h = clock(at, zoneOf(state)!).hour;
  return h < 12 || h >= 16 ? 0 : h >= 13 ? 1 : 2;
}

export const stricterState = (state: string | null | undefined) => Boolean(state && STRICTER.has(state));

/** "+13125550100" from however it was written, or null when it isn't a US number. */
export function usPhone(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (/ext|x\s*\d/i.test(text)) return null;
  const d = text.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null;
}
export const showPhone = (p: string) => p.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");
