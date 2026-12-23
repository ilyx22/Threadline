import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { requireOrgPage } from "@/lib/auth/guard";
import { dayAndTime, plural } from "@/lib/client/simple";
import { clientCounts, nextFilming, readyToFilm } from "@/lib/data/client-simple";
import { TestVideo } from "../_client/first-week";
import { Stuck, Title, card } from "../_client/parts";

export const metadata: Metadata = { title: "Film" };

const HOW = ["Put your phone on the stand and turn the light on.", "Open the link we send you. Ilyas will be there.", "Read the words on the screen. We'll keep the best take."];

/** When we film next, what to read first, and what happens on the day. */
export default async function FilmPage({ params }: { params: Promise<{ org: string }> }) {
  const { org: slug } = await params;
  const ctx = await requireOrgPage(slug, "recording.view");
  const [filming, counts, ready] = await Promise.all([nextFilming(ctx.org.id), clientCounts(ctx.org.id), readyToFilm(ctx.org.id)]);
  const toRead = ctx.can("scripts.approve") ? counts.scripts : 0;
  return (
    <div className="mx-auto max-w-[680px] space-y-6">
      <Title>Filming</Title>
      <section className={card}>
        {filming.at ? (
          <>
            <h2 className="text-[24px] font-semibold leading-tight text-ink">{dayAndTime(filming.at, filming.timeZone)}</h2>
            <p className="mt-1 text-[17px] text-muted">{ready ? `${plural(ready, "short video")}. We'll do them together.` : "We'll do it together."}</p>
          </>
        ) : (
          <>
            <h2 className="text-[24px] font-semibold leading-tight text-ink">No date yet</h2>
            <p className="mt-1 text-[17px] text-muted">Ilyas will message you to pick one.{ready ? ` ${plural(ready, "video is", "videos are")} ready to film.` : ""}</p>
          </>
        )}
        {toRead ? (
          <div className="mt-5 rounded-[16px] bg-surface p-4">
            <p className="text-[17px] font-medium text-ink">Read these first: {plural(toRead, "new script")}</p>
            <ButtonLink href={`/app/${slug}/film/scripts`} size="lg" variant="accent" className="mt-3 h-[52px] px-7 text-[16px]">
              {toRead === 1 ? "Read it now" : "Read them now"}
            </ButtonLink>
          </div>
        ) : null}
      </section>
      <section className={card}>
        <h2 className="text-[20px] font-semibold text-ink">On the day</h2>
        <ol className="mt-3 space-y-4">
          {HOW.map((t, i) => (
            <li key={t} className="flex items-center gap-4 text-[17px] text-ink">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-raised font-semibold">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      </section>
      {ready ? (
        <section className={card}>
          <h2 className="text-[20px] font-semibold text-ink">Filming on your own?</h2>
          <p className="text-[16px] text-muted">Your words and the upload button are here.</p>
          <ButtonLink href={`/app/${slug}/production/recording`} size="lg" variant="outline" className="mt-3 h-[52px] px-7 text-[16px]">
            Open my scripts
          </ButtonLink>
        </section>
      ) : null}
      {ctx.can("library.upload") ? (
        <section className={card}>
          <h2 className="text-[20px] font-semibold text-ink">Moved your setup?</h2>
          <p className="mb-3 text-[16px] text-muted">Send a 30 second test video and we&rsquo;ll check the light and sound.</p>
          <TestVideo slug={slug} />
        </section>
      ) : null}
      <Stuck />
    </div>
  );
}
