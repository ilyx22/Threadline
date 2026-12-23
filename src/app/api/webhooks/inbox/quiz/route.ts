import type { NextRequest } from "next/server";
import { handleInboxWebhook } from "@/lib/inbox/webhook";

export const dynamic = "force-dynamic";

/** Owner inbox: quiz submission (Threadline shape or Tally FORM_RESPONSE). Secret: INBOX_SECRET_QUIZ. */
export async function POST(req: NextRequest) {
  return handleInboxWebhook("quiz", req);
}
