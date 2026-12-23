import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgPage } from "@/lib/auth/guard";
import { PLACE, count, plural, shortDay } from "@/lib/client/simple";
import { nextFilming, simpleResults } from "@/lib/data/client-simple";
import { prisma } from "@/lib/db/client";
import { Stuck, Title, card } from "../_client/parts";

export const metadata: Metadata = { title: "Results" };

/** How it's going, in four plain numbers. */
export default async function ResultsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const ctx = await requireOrgPage(slug, "performance.view");
  const [r, { timeZone }, reports] = await Promise.all([simpleResults(ctx.org.id), nextFilming(ctx.org.id), prisma.weeklyReport.count({ where: { orgId: ctx.org.id, status: "final" } })]);
  if (!r.videos)
    return (
      <div className="mx-auto max-w-[680px] space-y-6">
        <Title>Nothing posted yet.</Title>
        <section className={card}>
          <p className="text-[17px] text-muted">Once your first video is out, you&rsquo;ll see here how many people watched and who got in touch.</p>
        </section>
        <Stuck />
      </div>
    );
  const numbers = [
    r.views !== null ? { v: count(r.views), k: "times your videos have been watched" } : null,
    { v: count(r.videos), k: r.videos === 1 ? "video posted for you" : "videos posted for you" },
    ctx.can("pipeline.view") ? { v: count(r.leads), k: r.leads === 1 ? "person who got in touch after watching" : "people who got in touch after watching" } : null,
  ].filter((n) => n !== null);
  return (
    <div className="space-y-6">
      <Title sub={r.views === null ? "The first numbers take a few days to come back." : undefined}>How it&rsquo;s going</Title>
      <div className="grid gap-4 sm:grid-cols-3">
        {numbers.map((n) => (
          <section key={n.k} className={card}>
            <p className="font-[family-name:var(--font-editorial)] text-[52px] leading-none text-ink">{n.v}</p>
            <p className="mt-2 text-[16px] text-muted">{n.k}</p>
          </section>
        ))}
      </div>
      {r.best ? (
        <section className={card}>
          <h2 className="text-[16px] font-medium text-muted">Your most watched video</h2>
          <p className="mt-1 text-[24px] font-semibold leading-tight text-ink">{r.best.title}</p>
          <p className="mt-1 text-[16px] text-muted">Watched {plural(r.best.views, "time")}</p>
        </section>
      ) : null}
      <section className={card}>
        <h2 className="text-[20px] font-semibold text-ink">Your latest videos</h2>
        <ul className="mt-2 divide-y divide-line-soft">
          {r.recent.map((v) => (
            <li key={v.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-4">
              <div className="min-w-0 flex-1 basis-[240px]">
                <p className="text-[17px] font-medium leading-snug text-ink">{v.title}</p>
                <p className="text-[15px] text-faint">
                  {shortDay(v.postedAt, timeZone)}
                  {v.places.map((p) => (
                    <span key={p.platform}>
                      ,{" "}
                      {p.url ? (
                        <a href={p.url} target="_blank" rel="noreferrer noopener" className="text-accent underline underline-offset-4">
                          {PLACE[p.platform] ?? p.platform}
                        </a>
                      ) : (
                        (PLACE[p.platform] ?? p.platform)
                      )}
                    </span>
                  ))}
                </p>
              </div>
              <p className="text-[16px] tabular text-ink">{v.views === null ? <span className="text-faint">No numbers yet</span> : `${count(v.views)} views`}</p>
            </li>
          ))}
        </ul>
      </section>
      {reports && ctx.can("reports.view") ? (
        <Link href={`/app/${slug}/reports`} className="inline-block px-1 text-[16px] text-accent underline underline-offset-4">
          Read your monthly reports
        </Link>
      ) : null}
      <Stuck />
    </div>
  );
}
