import type { NextRequest } from "next/server";
import { handleInboxWebhook } from "@/lib/inbox/webhook";

export const dynamic = "force-dynamic";

/** Owner inbox: ManyChat External Request. Secret: INBOX_SECRET_MANYCHAT (X-Threadline-Secret header). */
export async function POST(req: NextRequest) {
  return handleInboxWebhook("manychat", req);
}
