import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { requireInternal } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { isLiveAi } from "@/lib/ai";
import { STAGE_PLAIN } from "@/lib/sales/call-review";
import { parseReview } from "@/lib/sales/review-call";
import { formatDate } from "@/lib/utils/dates";
import { Accept, EmailDraft, TranscriptForm } from "./review";

export const metadata: Metadata = { title: "Call review" };

const panel = "rounded-lg border border-line bg-elevated p-5 sm:p-6";

/** Paste a call, see how it went against our own stages, keep what's right. */
export default async function CallReviewPage({ params }: { params: Promise<{ id: string; callId: string }> }) {
  await requireInternal("acquisition.view");
  const { id, callId } = await params;
  const call = await prisma.salesCall.findFirst({ where: { id: callId, prospectId: id }, include: { prospect: { select: { company: true, contactName: true } } } });
  if (!call) notFound();
  const r = parseReview(call.review);
  const who = call.prospect.contactName || call.prospect.company;
  const missed = r?.missed ?? [];
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={`${call.prospect.company}, ${formatDate(call.scheduledAt)}`} title={r ? `Your call with ${who}` : `How did it go with ${who}?`} description={r ? `You covered ${r.stages.length} of 10 parts. Nothing is saved to the call until you press Keep.` : "Paste the transcript. You'll see what you covered, what you missed and three things to do differently next time."} />

      {r ? (
        <>
          {r.isDemo ? <p className="rounded-[14px] bg-warning-soft p-4 text-[14px] text-warning">There&rsquo;s no AI key here, so this was done by simple word matching. It finds lines but can&rsquo;t judge them.</p> : null}
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Do this next time</h2>
            <ol className="mt-1 divide-y divide-line-soft">
              {r.coaching.map((c) => (
                <li key={c.stage} className="py-3">
                  <p className="text-[13.5px] text-faint">{STAGE_PLAIN[c.stage].name}</p>
                  <p className="text-[15.5px] leading-relaxed text-ink">{c.point}</p>
                </li>
              ))}
            </ol>
          </section>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <section className={panel}>
              <h2 className="text-[19px] font-semibold text-ink">What you covered</h2>
              {r.stages.length ? (
                <ul className="mt-1 divide-y divide-line-soft">
                  {r.stages.map((s, i) => (
                    <li key={s.stage} className="flex items-start justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-ink">{STAGE_PLAIN[s.stage].name}</p>
                        <p className="break-words text-[14px] leading-relaxed text-muted">&ldquo;{s.quote}&rdquo;</p>
                      </div>
                      <Accept callId={call.id} part="stage" index={i} accepted={s.accepted} label={STAGE_PLAIN[s.stage].name} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[14px] text-muted">No line clearly showed any of the 10 parts.</p>
              )}
            </section>
            <div className="space-y-6">
              <section className={panel}>
                <h2 className="text-[19px] font-semibold text-ink">What you missed</h2>
                {missed.length ? (
                  <ul className="mt-1 divide-y divide-line-soft">
                    {missed.map((m) => (
                      <li key={m.stage} className="flex justify-between gap-4 py-2.5 text-[15px] text-ink">
                        {STAGE_PLAIN[m.stage].name}
                        {m.required ? <span className="text-[13.5px] font-medium text-negative">Never skip this</span> : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[14px] text-muted">Nothing. You covered all 10.</p>
                )}
              </section>
              <section className={panel}>
                <h2 className="text-[19px] font-semibold text-ink">What held them back</h2>
                {r.objections.length ? (
                  <ul className="mt-1 divide-y divide-line-soft">
                    {r.objections.map((o, i) => (
                      <li key={i} className="flex items-start justify-between gap-4 py-3">
                        <p className="min-w-0 break-words text-[14.5px] leading-relaxed text-ink">&ldquo;{o.quote}&rdquo;</p>
                        <Accept callId={call.id} part="objection" index={i} accepted={o.accepted} label="this objection" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[14px] text-muted">No clear objection found.</p>
                )}
              </section>
            </div>
          </div>
          <section className={panel}>
            <h2 className="text-[19px] font-semibold text-ink">Follow-up email</h2>
            <p className="text-[14px] text-muted">{r.email.replaced ? "A simple starting point. Fill in the brackets." : "A draft. Change anything you like."} It won&rsquo;t save with a price in it, and it isn&rsquo;t sent from here.</p>
            <EmailDraft callId={call.id} text={r.email.text} accepted={r.email.accepted} />
          </section>
          {r.dropped || r.withheld ? <p className="text-[13.5px] text-faint">{[r.dropped ? `${r.dropped} suggested ${r.dropped === 1 ? "line was" : "lines were"} thrown away because the words weren't in the transcript.` : "", r.withheld ? `${r.withheld} ${r.withheld === 1 ? "line" : "lines"} in the transcript tried to give the AI orders and ${r.withheld === 1 ? "was" : "were"} hidden from it.` : ""].filter(Boolean).join(" ")}</p> : null}
          <details className={panel}>
            <summary className="cursor-pointer text-[15px] font-medium text-accent">Paste a different transcript</summary>
            <TranscriptForm callId={call.id} live={isLiveAi()} again />
          </details>
        </>
      ) : (
        <section className={panel}>
          <TranscriptForm callId={call.id} live={isLiveAi()} />
        </section>
      )}
      <Link href={`/admin/prospects/${id}`} className="inline-block text-[14px] text-accent underline underline-offset-4">
        Back to {who}
      </Link>
    </div>
  );
}
