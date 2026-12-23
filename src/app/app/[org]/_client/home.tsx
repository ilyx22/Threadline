import { ButtonLink } from "@/components/ui/button";
import type { AuthContext } from "@/lib/auth/guard";
import { count, dayAndTime, plural, weekTitle } from "@/lib/client/simple";
import { clientCounts, firstWeek, nextFilming, simpleResults } from "@/lib/data/client-simple";
import { prisma } from "@/lib/db/client";
import { cn } from "@/lib/utils/cn";
import { FirstWeek } from "./first-week";
import { Stuck, Title, card } from "./parts";

/** The client's Home: the one thing to do, how it's going, and when we next film. */
export async function ClientHome({ ctx, slug }: { ctx: AuthContext; slug: string }) {
  const orgId = ctx.org.id;
  const first = ctx.user.name.split(" ")[0] || ctx.user.name;
  const [week, filming, counts, results, ending] = await Promise.all([
    firstWeek(orgId),
    nextFilming(orgId),
    clientCounts(orgId),
    simpleResults(orgId),
    prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { offboardedAt: true, accessEndsAt: true } }),
  ]);
  const film = filming.at ? dayAndTime(filming.at, filming.timeZone) : null;

  if (ending.offboardedAt) {
    const record = await prisma.offboardingRecord.findUnique({ where: { orgId }, select: { exportAssetId: true } });
    const file = record?.exportAssetId ? await prisma.asset.findUnique({ where: { id: record.exportAssetId }, select: { storagePath: true } }) : null;
    return (
      <div className="space-y-6">
        <Title sub={ending.accessEndsAt ? `You can sign in until ${dayAndTime(ending.accessEndsAt, filming.timeZone)}.` : undefined}>Hi {first}. We&rsquo;ve finished working together.</Title>
        <section className={card}>
          <h2 className="text-[20px] font-semibold text-ink">Your files</h2>
          {file?.storagePath ? (
            <a href={`/api/files/${file.storagePath}`} className="text-[16px] text-accent underline underline-offset-4">
              Download everything we made
            </a>
          ) : (
            <p className="text-[16px] text-muted">We&rsquo;re putting them together. The download will show up here.</p>
          )}
        </section>
      </div>
    );
  }

  // Before the first session the only job is getting ready for it.
  if (week && week.sessionAt.getTime() > Date.now() && (week.left > 0 || (!counts.scripts && !counts.videos)))
    return (
      <div className="mx-auto max-w-[680px] space-y-6">
        <Title sub={film ? (week.left ? `Then we film together on ${film}.` : `We film together on ${film}.`) : undefined}>{weekTitle(first, week.left)}</Title>
        <FirstWeek slug={slug} steps={week.steps} />
        {week.left === 0 ? (
          <section className={card}>
            <h2 className="text-[20px] font-semibold text-ink">Your part is done</h2>
            <p className="text-[16px] text-muted">We&rsquo;re writing your first videos now. We&rsquo;ll tell you in Slack when they&rsquo;re ready to read.</p>
          </section>
        ) : null}
        <Stuck />
      </div>
    );

  const videos = ctx.can("production.approve") ? counts.videos : 0;
  const scripts = ctx.can("scripts.approve") ? counts.scripts : 0;
  const jobs = [
    videos ? { key: "watch", title: videos === 1 ? "Watch your new video" : `Watch your ${videos} new videos`, minutes: videos * 2, href: `/app/${slug}/watch`, button: videos === 1 ? "Watch it now" : "Watch them now" } : null,
    scripts ? { key: "read", title: scripts === 1 ? "Read your next script" : `Read your ${scripts} new scripts`, minutes: scripts * 2, href: `/app/${slug}/film/scripts`, button: scripts === 1 ? "Read it now" : "Read them now" } : null,
    counts.other && ctx.can("production.approve") ? { key: "other", title: `Read the titles and captions for ${plural(counts.other, "video")}`, minutes: counts.other, href: `/app/${slug}/approvals`, button: "Read them now" } : null,
  ].filter((j) => j !== null);

  return (
    <div className="space-y-6">
      <Title>
        Hi {first}.{jobs.length === 1 ? " One thing to do." : jobs.length ? ` ${["", "", "Two", "Three"][jobs.length]} things to do.` : ""}
      </Title>
      {jobs.map((j, i) => (
        <section key={j.key} className={i === 0 ? "rounded-[22px] bg-ink p-6 text-on-ink sm:p-8" : card}>
          <h2 className="text-[24px] font-semibold leading-tight">{j.title}</h2>
          <p className={i === 0 ? "mt-1 text-[16px] opacity-80" : "mt-1 text-[16px] text-muted"}>About {plural(j.minutes, "minute")}. You can do it from your phone.</p>
          <ButtonLink href={j.href} size="lg" variant={i === 0 ? "outline" : "accent"} className={cn("mt-5 h-[52px] px-7 text-[16px]", i === 0 && "border-transparent bg-elevated text-ink hover:bg-raised")}>
            {j.button}
          </ButtonLink>
        </section>
      ))}
      {jobs.length ? null : (
        <section className={card}>
          <h2 className="text-[24px] font-semibold text-ink">You&rsquo;re all done</h2>
          <p className="mt-1 text-[16px] text-muted">We&rsquo;ll tell you in Slack when we need you. Nothing else to do.</p>
        </section>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <section className={card}>
          <h2 className="text-[16px] font-medium text-muted">People have watched you</h2>
          {results.views !== null ? (
            <>
              <p className="font-[family-name:var(--font-editorial)] text-[56px] leading-none text-ink">{count(results.views)}</p>
              <p className="mt-1 text-[16px] text-muted">times so far, across {plural(results.videos, "video")}.</p>
            </>
          ) : (
            <p className="mt-1 text-[17px] text-ink">{results.videos ? "Your videos are out. The first numbers take a few days to come back." : "Your first video isn't out yet. The number shows up here once it is."}</p>
          )}
        </section>
        <section className={card}>
          <h2 className="text-[16px] font-medium text-muted">Next time we film</h2>
          {film ? (
            <>
              <p className="mt-1 text-[24px] font-semibold leading-tight text-ink">{film}</p>
              <p className="mt-2 text-[16px] text-muted">Ilyas will be on the call and tell you what to do. Wear something plain.</p>
            </>
          ) : (
            <p className="mt-1 text-[17px] text-ink">We haven&rsquo;t set a date yet. Ilyas will message you to pick one.</p>
          )}
        </section>
      </div>
      <Stuck />
    </div>
  );
}
