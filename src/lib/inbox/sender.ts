import type { LeadChannel } from "@/lib/leads";

/**
 * Reply sender. STUB: no sender is registered, so nothing is ever sent.
 *
 * The inbox never sends on its own. A send happens only when the owner
 * presses "Approve and send" on one draft, and even then only through a
 * sender registered for that lead's channel. None is registered in this
 * skeleton: the press records the approval and reports that the owner must
 * send it themselves, then press "Mark sent".
 *
 * A real sender (Smartlead reply API for email, HeyReach for LinkedIn,
 * ManyChat for Instagram) implements ReplySender and is registered only when
 * its key is configured. Never log the key or the message.
 */
export type OutgoingReply = { inquiryId: string; draftId: string; channel: LeadChannel; to: { name: string; email: string | null; profileUrl: string | null }; body: string };

export type SendResult = { sent: true; providerRef?: string | null } | { sent: false; reason: string };

export interface ReplySender {
  readonly name: string;
  send(reply: OutgoingReply): Promise<SendResult>;
}

const senders = new Map<LeadChannel, ReplySender>();

/** Register a sender for a channel (tests, or a configured provider later). Null removes it. */
export function registerSender(channel: LeadChannel, sender: ReplySender | null) {
  if (sender) senders.set(channel, sender);
  else senders.delete(channel);
}

export async function sendReply(reply: OutgoingReply): Promise<SendResult> {
  const sender = senders.get(reply.channel);
  if (!sender) return { sent: false, reason: `No sender is configured for ${reply.channel.replace(/_/g, " ")}. Nothing was sent: send it yourself, then press Mark sent.` };
  return sender.send(reply);
}
