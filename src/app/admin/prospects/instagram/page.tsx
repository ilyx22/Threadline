import type { Metadata } from "next";
import Link from "next/link";
import { AtSign, FileText } from "lucide-react";
import { requireInternal } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { PageHeader } from "@/components/admin/page-header";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { EmptyState } from "@/components/ui/feedback";
import { IG_STAGES, IG_STAGE_LABEL, OPENERS, fillOpener, openerOfDay, peopleFor, type IgStage } from "@/lib/owner/ig-batch";
import { addDaysYmd, igDmFloor, ukToday, ymdToDate } from "@/lib/owner/kpis";
import { ImportIgBatchButton } from "../ig-import";
import { IgRowActions } from "./ig-row-actions";

export const metadata: Metadata = { title: "Instagram: to DM today" };

/**
 * Instagram: to DM today. The next N "To DM" prospects (N = the day's ramp:
 * 10, then capped at 15), each with both openers filled in and one-click copy.
 */
export default async function InstagramQueuePage() {
  await requireInternal("acquisition.view");
  const today = ukToday();
  const n = igDmFloor(today) ?? 10;
  const opener = openerOfDay(today);

  const [queue, sentToday, counts] = await Promise.all([
    prisma.prospect.findMany({
      where: { igStage: "to_dm" },
      orderBy: [{ nextActionDueAt: "asc" }, { createdAt: "asc" }],
      take: n,
      select: { id: true, company: true, contactName: true, igHandle: true, igDetail: true, igStage: true, website: true, sourceNote: true },
    }),
    prisma.prospect.count({
      where: { igStage: "opener_sent", igStageAt: { gte: ymdToDate(today), lt: ymdToDate(addDaysYmd(today, 1)) } },
    }),
    prisma.prospect.groupBy({ by: ["igStage"], where: { igStage: { not: null } }, _count: true }),
  ]);
  const countOf = (s: IgStage) => counts.find((c) => c.igStage === s)?._count ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <Link href="/admin/prospects" className="hover:text-muted">
            Prospects
          </Link>
        }
        title="Instagram: to DM today"
        description={`Next ${n} to message · ${sentToday} marked sent today · today's opener is ${opener} (odd days B, even days C)`}
        actions={
          <>
            <ButtonLink href="/admin/sops/instagram-dms-email-replies" variant="ghost" size="sm" icon={FileText}>
              SOP
            </ButtonLink>
            <ImportIgBatchButton />
          </>
        }
      />

      <nav aria-label="Instagram stages" className="flex flex-wrap gap-1.5">
        {IG_STAGES.map((s) => (
          <span key={s} className="rounded-full border border-line px-2.5 py-1 text-[12px] text-muted">
            {IG_STAGE_LABEL[s]} <span className="tabular text-ink">{countOf(s)}</span>
          </span>
        ))}
      </nav>

      {queue.length === 0 ? (
        <EmptyState
          icon={AtSign}
          title="Nobody left to DM"
          description="Import this week's sweep CSV to fill the queue. Handles already in Prospects are skipped."
          action={<ImportIgBatchButton />}
        />
      ) : (
        <ol className="space-y-3">
          {queue.map((p, i) => {
            const fill = (t: string) => fillOpener(t, { name: p.contactName ?? "", firm: p.company, detail: p.igDetail, people: peopleFor(p.sourceNote) });
            const order: ("B" | "C")[] = opener === "B" ? ["B", "C"] : ["C", "B"];
            return (
              <li key={p.id} className="rounded-lg border border-line bg-elevated p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11.5px] tabular text-faint">#{i + 1}</p>
                    <Link href={`/admin/prospects/${p.id}`} className="text-[15px] font-medium text-ink hover:underline">
                      {p.company}
                    </Link>
                    <p className="text-[12.5px] text-muted">
                      {p.contactName ? `${p.contactName} · ` : ""}
                      {p.igHandle ? (
                        <a href={`https://www.instagram.com/${p.igHandle}/`} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                          @{p.igHandle}
                        </a>
                      ) : null}
                    </p>
                  </div>
                  <IgRowActions id={p.id} stage={(p.igStage ?? "to_dm") as IgStage} />
                </div>
                {p.igDetail ? (
                  <p className="mt-2 text-[12.5px] text-muted">
                    <span className="text-faint">Detail to mention: </span>
                    {p.igDetail}
                  </p>
                ) : null}
                <div className="mt-3 grid gap-2 md:grid-cols-2">
                  {order.map((key) => {
                    const text = fill(OPENERS[key]);
                    return (
                      <div key={key} className={`rounded-md border px-3 py-2 ${key === opener ? "border-accent-line bg-accent-soft/40" : "border-line bg-surface"}`}>
                        <div className="flex items-center justify-between gap-2">
                          <Badge tone={key === opener ? "accent" : "outline"}>Opener {key}{key === opener ? " · today" : ""}</Badge>
                          <CopyButton value={text} />
                        </div>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-ink">{text}</p>
                      </div>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
