import { NextResponse, type NextRequest } from "next/server";
import { ingestApplicationForm } from "@/lib/leads/applications";
import { parseApplicationForm } from "@/lib/leads/form";
import { presentedSecrets, secretMatches } from "@/lib/inbox/secret";
import { log, reportError } from "@/lib/log";
import { LIMITS, rateLimitAsync } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/webhooks/leads/form: the application form's answers (Tally).
 * Off until INBOX_SECRET_FORM is set (16+ characters). Tally sends the secret as
 * a custom header, X-Threadline-Secret. Nothing is sent back to the person.
 */
export async function POST(req: NextRequest) {
  const limited = await rateLimitAsync("leads:form", LIMITS.webhook);
  if (!limited.ok) return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": String(limited.retryAfterSeconds) } });
  const expected = process.env.INBOX_SECRET_FORM?.trim();
  if (!expected || expected.length < 16) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const text = await req.text();
  if (text.length > 1_000_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  if (!secretMatches(expected, presentedSecrets("quiz", req.headers, new URL(req.url), null))) return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = parseApplicationForm(body);
  if (!parsed.ok) {
    log("warn", "leads.form_unreadable", { reason: parsed.reason });
    return NextResponse.json({ error: parsed.reason }, { status: 400 });
  }
  try {
    const r = await ingestApplicationForm(parsed.form);
    log("info", "leads.form", { applicationId: r.id, outcome: r.outcome, fit: r.fit });
    return NextResponse.json({ received: true, outcome: r.outcome });
  } catch (e) {
    await reportError(e, { event: "leads.form" });
    return NextResponse.json({ error: "could not store the answers" }, { status: 500 });
  }
}
