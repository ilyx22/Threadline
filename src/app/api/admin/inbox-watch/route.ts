import { NextResponse } from "next/server";
import { requireInternalStrict } from "@/lib/auth/guard";
import { remindWaiting, waitingPeople } from "@/lib/inbox/waiting";
import { reportError } from "@/lib/log";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/inbox-watch. An open admin tab asks once a minute how many
 * people are waiting; the same call sends any reminder that has come due.
 */
export async function GET() {
  try {
    await requireInternalStrict("acquisition.view");
  } catch {
    return NextResponse.json({ error: "not allowed" }, { status: 403 });
  }
  await remindWaiting().catch((e) => reportError(e, { event: "inbox.reminders" }));
  const waiting = (await waitingPeople()).filter((p) => p.since).length;
  return NextResponse.json({ waiting }, { headers: { "cache-control": "no-store" } });
}
