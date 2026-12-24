import { callerKey, rateLimitAsync } from "@/lib/security/rate-limit";
import { recordSeen } from "@/lib/dream100/pages";

export const dynamic = "force-dynamic";

/** The page itself says it was opened or played. Always answers the same, so it can't be used to test links. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const done = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  if (!(await rateLimitAsync(await callerKey("p"), { limit: 30, windowMs: 60_000 })).ok) return done;
  const kind = (await request.text()).slice(0, 10);
  if (kind === "open" || kind === "play") await recordSeen((await params).token, kind);
  return done;
}
