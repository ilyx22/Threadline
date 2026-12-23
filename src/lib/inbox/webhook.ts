import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { WorkflowError } from "@/lib/domain/workflow";
import { log, reportError } from "@/lib/log";
import { LIMITS, rateLimitAsync } from "@/lib/security/rate-limit";
import { ADAPTERS } from "./adapters";
import { ingestInbound } from "./index";
import { configuredSecret, presentedSecrets, secretMatches } from "./secret";
import type { InboxSource } from "./types";

/**
 * POST /api/webhooks/inbox/{smartlead|heyreach|manychat|quiz}
 *
 * 503 until the source's INBOX_SECRET_* is set; 401 without the secret; 200
 * for a stored, repeated or ignored delivery (so providers stop retrying);
 * 400 for a body that cannot be read. Nothing is sent back to the lead.
 */
export async function handleInboxWebhook(source: InboxSource, req: NextRequest) {
  const limited = await rateLimitAsync(`inbox:${source}`, LIMITS.webhook);
  if (!limited.ok) return NextResponse.json({ error: "rate limited" }, { status: 429, headers: { "retry-after": String(limited.retryAfterSeconds) } });

  const expected = configuredSecret(source);
  if (!expected) return NextResponse.json({ error: "not configured" }, { status: 503 });

  const text = await req.text();
  if (text.length > 1_000_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }

  if (!secretMatches(expected, presentedSecrets(source, req.headers, new URL(req.url), body))) {
    log("warn", "inbox.webhook_unauthorised", { source });
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }
  if (body === null) return NextResponse.json({ error: "invalid JSON" }, { status: 400 });

  const adapted = ADAPTERS[source](body);
  if (!adapted.ok) {
    if ("ignored" in adapted) {
      log("info", "inbox.webhook_ignored", { source, reason: adapted.ignored });
      return NextResponse.json({ received: true, outcome: "ignored" });
    }
    log("warn", "inbox.webhook_invalid", { source, reason: adapted.invalid });
    return NextResponse.json({ error: adapted.invalid }, { status: 400 });
  }

  try {
    const r = await ingestInbound(adapted.lead);
    const outcome = r.duplicate ? "duplicate" : r.merged ? "merged" : "created";
    log("info", "inbox.webhook", { source, inquiryId: r.inquiryId, outcome, category: r.category, score: r.score, drafted: Boolean(r.draftId) });
    return NextResponse.json({ received: true, outcome });
  } catch (e) {
    if (e instanceof WorkflowError) return NextResponse.json({ error: e.message }, { status: /internal/.test(e.message) ? 503 : 422 });
    await reportError(e, { event: "inbox.webhook", source });
    return NextResponse.json({ error: "could not store the message" }, { status: 500 });
  }
}
