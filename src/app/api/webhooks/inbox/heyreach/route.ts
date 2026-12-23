import type { NextRequest } from "next/server";
import { handleInboxWebhook } from "@/lib/inbox/webhook";

export const dynamic = "force-dynamic";

/** Owner inbox: HeyReach message-reply webhook. Secret: INBOX_SECRET_HEYREACH (?secret= on the URL). */
export async function POST(req: NextRequest) {
  return handleInboxWebhook("heyreach", req);
}
