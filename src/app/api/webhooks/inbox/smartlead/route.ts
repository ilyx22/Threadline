import type { NextRequest } from "next/server";
import { handleInboxWebhook } from "@/lib/inbox/webhook";

export const dynamic = "force-dynamic";

/** Owner inbox: Smartlead EMAIL_REPLY webhook. Secret: INBOX_SECRET_SMARTLEAD (?secret= on the URL). */
export async function POST(req: NextRequest) {
  return handleInboxWebhook("smartlead", req);
}
