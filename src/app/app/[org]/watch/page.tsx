import type { Metadata } from "next";
import { requireOrgPage } from "@/lib/auth/guard";
import { videosToWatch } from "@/lib/data/client-simple";
import { contentScope } from "@/lib/team/scope";
import { Decide } from "../_client/decide";
import { Stuck, Title, card } from "../_client/parts";

export const metadata: Metadata = { title: "Watch" };

/** New videos, one at a time. */
export default async function WatchPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const ctx = await requireOrgPage(slug, "production.view");
  const scope = await contentScope(ctx.org.id, ctx.user.id, ctx.role);
  const videos = (await videosToWatch(ctx.org.id)).filter((v) => !scope || scope.includes(v.id));
  const v = videos[0];
  if (!v)
    return (
      <div className="mx-auto max-w-[680px] space-y-6">
        <Title>Nothing to watch right now.</Title>
        <section className={card}>
          <p className="text-[17px] text-muted">We&rsquo;ll tell you in Slack when your next videos are ready. Nothing is posted until you say yes.</p>
        </section>
        <Stuck />
      </div>
    );
  return (
    <div className="mx-auto max-w-[680px] space-y-6">
      <Title sub={videos.length > 1 ? `${videos.length} videos left to watch.` : "This is the last one."}>Happy with this one?</Title>
      <section className={card}>
        {v.src ? (
          <video key={v.id} src={v.src} controls playsInline preload="metadata" className="mx-auto max-h-[52vh] w-full rounded-[16px] bg-black" />
        ) : (
          <a href={v.link ?? "#"} target="_blank" rel="noreferrer noopener" className="flex h-40 items-center justify-center rounded-[16px] bg-raised text-[17px] font-medium text-accent underline underline-offset-4">
            Watch the video
          </a>
        )}
        <h2 className="mt-5 text-[20px] font-semibold leading-snug text-ink">{v.title}</h2>
        {v.again ? <p className="text-[16px] text-muted">We changed this one after what you told us.</p> : null}
        <div className="mt-5">
          <Decide key={v.id} slug={slug} kind="content" id={v.id} hash={v.hash} canDecide={ctx.can("production.approve")} />
        </div>
      </section>
      <Stuck />
    </div>
  );
}
