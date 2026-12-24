import * as React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentUser, isInternalUser } from "@/lib/auth/guard";
import { STAGE_LABEL } from "@/lib/dream100/content";
import { pageByToken } from "@/lib/dream100/pages";
import { Player, Seen } from "./seen";
import css from "./page.module.css";

export const dynamic = "force-dynamic";

const load = React.cache(async (token: string) => {
  const user = await currentUser();
  const internal = user ? await isInternalUser(user) : false;
  const page = await pageByToken(token, internal);
  return page ? { ...page, internal } : null;
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const page = await load((await params).token);
  const title = page ? `Made for ${page.company}` : "Not found";
  const description = page ? "A short video plan, a finished script and more." : undefined;
  return { title: { absolute: title }, description, robots: { index: false, follow: false }, referrer: "no-referrer", openGraph: { title, description, images: [] }, twitter: { card: "summary", title, description, images: [] } };
}

/** **bold** and [label](https://link). Everything else is plain text. */
function T({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https:\/\/[^\s)]+\))/g).map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part);
        if (link)
          return (
            <a key={i} href={link[2]} target="_blank" rel="noreferrer">
              {link[1]}
            </a>
          );
        return part;
      })}
    </>
  );
}

const TOC = [
  ["proof", "Does this work for a business like yours?"],
  ["offer", "Your next video, free"],
  ["problem", "What's holding your videos back"],
  ["others", "What others in your field are doing"],
  ["strategy", "The strategy"],
  ["plan", "12 weeks of videos"],
  ["script", "A full script, ready to film"],
  ["magnet", "Something free to give your viewers"],
  ["email", "Your weekly emails, with one written"],
  ["questions", "Questions you might have"],
] as const;

const QUESTIONS = [
  ["What would you do every month?", "Research what your buyers are asking, write the scripts, send you a filming kit, direct you live while you film, edit, post, and send you a monthly report. That's 24 to 30 videos a month on LinkedIn, Instagram, TikTok, YouTube and Facebook."],
  ["How much of my time does it take?", "You film twice a month and read from a prompter. With approvals, it's about 6 hours a month."],
  ["Do I need to be good on camera?", "No. I'm on the call with you while you film, so you don't have to judge your own takes."],
  ["Who writes the scripts?", "We do, from things you've said and the questions your buyers ask. Nothing is posted until you approve it."],
  ["Do you have client results?", "Not to show you yet. That's why I'd rather make you a video than ask you to take my word for it."],
  ["What does it cost?", "It depends on what you need, so I'd rather go through it on a call."],
] as const;

function Offer() {
  return (
    <>
      <ol className={css.steps}>
        <li><b>Both</b><span>A quick call to agree the video.</span></li>
        <li><b>You</b><span>Film the script on this page on your phone, with me on a video call directing you. It takes about 30 minutes, and you don&rsquo;t need any kit.</span></li>
        <li><b>We</b><span>Edit it, add captions, design the cover and write the caption.</span></li>
        <li><b>Both</b><span>I show you the finished video on a call. You post it.</span></li>
      </ol>
      <p className={css.ways}><strong>Two ways to say yes:</strong> reply “sounds good” to my message, or pick a time.</p>
      <a className={css.button} href="/apply">Pick a time</a>
    </>
  );
}

export default async function PersonPage({ params }: { params: Promise<{ token: string }> }) {
  const page = await load((await params).token);
  if (!page) notFound();
  const c = page.content;
  const toc = [...(page.clip ? [["clip", "A finished clip from your own video"] as const] : []), ...TOC.filter(([id]) => id !== "others" || c.others.length)];
  return (
    <div className={css.page}>
      {page.internal ? <p className={css.bar}>{page.live ? "This page is live. Your own visits aren't counted." : "Draft. Only you can see this."}</p> : <Seen token={page.token} />}
      <main className={css.main}>
        <h1>{c.title}</h1>
        <Player src={page.player} token={page.internal ? null : page.token} name={page.firstName} />
        {page.firstName ? <p className={css.under}>{page.firstName}, please don&rsquo;t skip this one. It explains everything below.</p> : null}

        <h2>Why I reached out</h2>
        {c.why.map((p, i) => <p key={i}><T>{p}</T></p>)}

        {page.clip ? (
          <>
            <h2 id="clip">I&rsquo;ve already made one for you</h2>
            <p>This is cut from one of your own videos. Nobody else has seen it. If you like it, tell me, and we&rsquo;ll get it ready for you to post.</p>
            <div className={css.clip}><Player src={page.clip} token={null} name="" label="Play the clip" /></div>
          </>
        ) : null}

        <h2>How I&rsquo;d like to help</h2>
        <p>You run a company. Finding ideas, writing scripts, editing and posting is a second job. That&rsquo;s the part we do.</p>
        <p>You film twice a month, and we direct you live. The aim is more of the right people booking a call with you, not just more views.</p>

        <nav aria-label="What's inside">
          <h2>What&rsquo;s inside</h2>
          <ol className={css.toc}>{toc.map(([id, label]) => <li key={id}><a href={`#${id}`}>{label}</a></li>)}</ol>
        </nav>

        <h2 id="proof">Does this work for a business like yours?</h2>
        {c.proof.map((p, i) => <p key={i}><T>{p}</T></p>)}

        <h2 id="offer">Your next video, free</h2>
        <p>I&rsquo;d like to make the first one with you, so you can judge the work and not the pitch.</p>
        <Offer />

        <h2 id="problem">What&rsquo;s holding your videos back</h2>
        {c.problem.map((b) => <React.Fragment key={b.title}><h3>{b.title}</h3><p><T>{b.text}</T></p></React.Fragment>)}

        {c.others.length ? (
          <>
            <h2 id="others">What others in your field are doing</h2>
            {c.others.map((b) => <React.Fragment key={b.title}><h3>{b.title}</h3><p><T>{b.text}</T></p></React.Fragment>)}
            {c.edge ? <div className={css.note}><p><strong>Where you have the edge</strong></p><p><T>{c.edge}</T></p></div> : null}
          </>
        ) : null}

        <h2 id="strategy">The strategy</h2>
        <p><strong>One idea:</strong> <T>{c.idea}</T></p>
        {c.themes.map((b, i) => <React.Fragment key={b.title}><h3>{i + 1}. {b.title}</h3><p><T>{b.text}</T></p></React.Fragment>)}
        <div className={css.note}><p><strong>How it leads to calls</strong></p><p><T>{c.path}</T></p></div>

        <h2 id="plan">12 weeks of videos</h2>
        <p><T>{c.planIntro}</T></p>
        <ol className={css.plan}>
          {c.plan.map((v, i) => (
            <li key={i}>
              <span className={css.meta}>Week {i + 1}, {v.week}. {STAGE_LABEL[v.stage]}</span>
              <strong>{v.title}</strong>
              <span><T>{v.note}</T></span>
            </li>
          ))}
        </ol>

        <div className={css.note}><p><strong>If we did this every month</strong></p><p>This is one main video a week. We&rsquo;d make 24 to 30 videos a month around the same themes, and post them on LinkedIn, Instagram, TikTok, YouTube and Facebook.</p></div>

        <h2 id="script">A full script, ready to film</h2>
        <p><T>{c.scriptIntro}</T></p>
        <div className={`${css.card} ${css.script}`}>
          {c.script.map((p, i) => <p key={i}>{p}</p>)}
          {c.blanks.map((p, i) => <p key={`b${i}`} className={css.blank}>{p}</p>)}
        </div>
        <p className={css.small}><T>{c.filming}</T></p>
        <div className={css.note}>
          <p><strong>Why each part is there</strong></p>
          {c.reasons.map((r) => <p key={r.title}><strong>{r.title}:</strong> <T>{r.text}</T></p>)}
        </div>

        <h2 id="magnet">Something free to give your viewers</h2>
        <p>Say a video gets 5,000 views. Most of those people aren&rsquo;t ready to book a call that day. With nothing else to do next, they scroll on and you lose them. Something free and useful gives them a reason to join your email list.</p>
        <p><T>{c.magnetIntro}</T></p>
        <div className={css.card}>
          <p className={css.big}>{c.magnet.title}</p>
          <p><T>{c.magnet.text}</T></p>
          {c.magnet.steps.map((s) => (
            <React.Fragment key={s.title}>
              <h3>{s.title}</h3>
              {s.text ? <p><T>{s.text}</T></p> : null}
              {s.list ? <ol>{s.list.map((x) => <li key={x}>{x}</li>)}</ol> : null}
              {s.table ? (
                <div className={css.wrap} tabIndex={0} role="region" aria-label={s.title}>
                  <table>
                    <thead><tr>{s.table.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                    <tbody>{s.table.rows.map((r, i) => <tr key={i}>{s.table!.head.map((_, j) => <td key={j}>{r[j] || " "}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              ) : null}
              {s.note ? <p className={css.small}>{s.note}</p> : null}
            </React.Fragment>
          ))}
        </div>

        <h2 id="email">Your weekly emails, with one written</h2>
        <p><T>{c.emailsIntro}</T></p>
        <ol className={css.steps}>{c.emails.map((e) => <li key={e.day}><b>{e.day}</b><span><T>{e.text}</T></span></li>)}</ol>
        <p className={css.ways}>Here&rsquo;s one, ready to send:</p>
        <div className={css.card}><p><strong>Subject:</strong> {c.email.subject}</p>{c.email.body.map((p, i) => <p key={i}>{p}</p>)}</div>
        {c.emailNote ? <p className={css.small}><T>{c.emailNote}</T></p> : null}

        <h2 id="questions">Questions you might have</h2>
        {QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}

        <h2>If you want this every month</h2>
        <p className={css.big}>1 million views in 6 months, or we refund the shortfall.</p>
        <ol className={css.steps}>
          <li><b>You</b><span>Film twice a month and approve what goes out.</span></li>
          <li><b>We</b><span>Research what your buyers are asking, write the scripts, send you a filming kit and direct you live. Then we edit, post and report.</span></li>
          <li><b>You get</b><span>24 to 30 videos a month on five platforms. They&rsquo;re yours to keep.</span></li>
        </ol>
        <p className={css.small}>You can walk away in the first week. I&rsquo;ll take you through the terms on the call.</p>

        <h2>Who I am</h2>
        <p>I&rsquo;m Ilyas, and I run Threadline. I&rsquo;ve spent years studying what makes top short-form ads work, and I&rsquo;ve worked with hundreds of creators on brand campaigns. Threadline puts that to work for founders, using the stories they already have. I lead the strategy myself and check every script and video before it goes out.</p>

        <h2>Shall we make the first one?</h2>
        <Offer />
      </main>
    </div>
  );
}
