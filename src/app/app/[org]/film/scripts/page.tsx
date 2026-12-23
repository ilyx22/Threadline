import type { Metadata } from "next";
import Link from "next/link";
import { requireOrgPage } from "@/lib/auth/guard";
import { scriptsToRead } from "@/lib/data/client-simple";
import { Decide } from "../../_client/decide";
import { Stuck, Title, card } from "../../_client/parts";

export const metadata: Metadata = { title: "Read your scripts" };

/** The words for the next session, one script at a time. */
export default async function ScriptsPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const ctx = await requireOrgPage(slug, "scripts.view");
  const scripts = await scriptsToRead(ctx.org.id);
  const s = scripts[0];
  if (!s)
    return (
      <div className="mx-auto max-w-[680px] space-y-6">
        <Title>Nothing to read right now.</Title>
        <section className={card}>
          <p className="text-[17px] text-muted">We&rsquo;ll tell you in Slack when your next scripts are ready.</p>
          <Link href={`/app/${slug}/film`} className="mt-3 inline-block text-[16px] text-accent underline underline-offset-4">
            Back to Film
          </Link>
        </section>
        <Stuck />
      </div>
    );
  return (
    <div className="mx-auto max-w-[680px] space-y-6">
      <Title sub={scripts.length > 1 ? `Read it out loud. ${scripts.length} left.` : "Read it out loud. This is the last one."}>Does this sound like you?</Title>
      <section className={card}>
        <h2 className="text-[16px] font-medium text-muted">{s.title}</h2>
        <div className="mt-3 space-y-4 text-[20px] leading-relaxed text-ink">
          {[s.hook, s.body, s.cta].filter((t) => t.trim()).map((t, i) => (
            <p key={i} className="whitespace-pre-wrap break-words">
              {t}
            </p>
          ))}
        </div>
        <div className="mt-6">
          <Decide key={s.id} slug={slug} kind="script" id={s.id} hash={s.hash} canDecide={ctx.can("scripts.approve")} />
        </div>
      </section>
      <Stuck />
    </div>
  );
}
