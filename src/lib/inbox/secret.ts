import { createHash, timingSafeEqual } from "node:crypto";
import type { InboxSource } from "./types";

/**
 * Shared-secret check for the inbox webhooks.
 *
 * Each source has its own secret in the environment (INBOX_SECRET_SMARTLEAD,
 * INBOX_SECRET_HEYREACH, INBOX_SECRET_MANYCHAT, INBOX_SECRET_QUIZ). With no
 * secret set, the endpoint refuses everything. The sender presents it in the
 * first of these it can set:
 *
 *   X-Threadline-Secret: <secret>          (ManyChat External Request headers, the quiz)
 *   Authorization: Bearer <secret>
 *   ?secret=<secret> on the webhook URL    (Smartlead, HeyReach: URL only)
 *   "secret_key" in a Smartlead body       (Smartlead's own webhook secret field; VERIFY)
 *
 * The comparison is constant-time over hashes. A secret is never logged.
 */
export function secretEnvName(source: InboxSource) {
  return `INBOX_SECRET_${source.toUpperCase()}`;
}

export function configuredSecret(source: InboxSource, env: Record<string, string | undefined> = process.env) {
  const v = env[secretEnvName(source)]?.trim();
  return v && v.length >= 16 ? v : null;
}

export function presentedSecrets(source: InboxSource, headers: Headers, url: URL, body: unknown): string[] {
  const out: string[] = [];
  const h = headers.get("x-threadline-secret");
  if (h) out.push(h.trim());
  const auth = headers.get("authorization");
  if (auth && /^bearer\s+/i.test(auth)) out.push(auth.replace(/^bearer\s+/i, "").trim());
  const q = url.searchParams.get("secret");
  if (q) out.push(q.trim());
  if (source === "smartlead" && body && typeof body === "object" && typeof (body as Record<string, unknown>).secret_key === "string") out.push(((body as Record<string, unknown>).secret_key as string).trim());
  return out.filter(Boolean);
}

const digest = (s: string) => createHash("sha256").update(s).digest();

export function secretMatches(expected: string, presented: string[]) {
  const e = digest(expected);
  return presented.some((p) => timingSafeEqual(e, digest(p)));
}
