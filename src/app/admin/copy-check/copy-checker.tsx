"use client";

import * as React from "react";
import { COPY_KINDS, checkCopy, wordCount, type CopyKind } from "@/lib/owner/copy-check";
import { CopyButton } from "@/components/ui/copy-button";
import { Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

export function CopyChecker() {
  const [text, setText] = React.useState("");
  const [kind, setKind] = React.useState<CopyKind>("first");
  const problems = checkCopy(text, kind);
  const empty = !text.trim();
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <section className="space-y-4 rounded-lg border border-line bg-elevated p-5 sm:p-6">
        <div role="group" aria-label="What is it?" className="flex flex-wrap gap-2">
          {(Object.keys(COPY_KINDS) as CopyKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} onClick={() => setKind(k)} className={cn("inline-flex h-10 items-center rounded-full border px-4 text-[14px] font-medium transition-colors", k === kind ? "border-ink bg-ink text-on-ink" : "border-line-strong bg-elevated text-ink hover:border-line-hover")}>
              {COPY_KINDS[k].label}
            </button>
          ))}
        </div>
        <Textarea aria-label="Your words" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste it here" />
        <div className="flex items-center justify-between text-[13.5px] text-faint">
          <span>
            {wordCount(text)} of {COPY_KINDS[kind].maxWords} words
          </span>
          {empty ? null : <CopyButton value={text} />}
        </div>
      </section>
      <section aria-live="polite" className={cn("rounded-lg border bg-elevated p-5 sm:p-6", !empty && !problems.length ? "border-2 border-positive" : "border-line")}>
        <h2 className="text-[19px] font-semibold text-ink">{empty ? "What it checks" : problems.length ? `${problems.length} ${problems.length === 1 ? "thing" : "things"} to fix` : "No rule broken"}</h2>
        {empty ? (
          <p className="mt-1 text-[14.5px] leading-relaxed text-muted">Words we don&rsquo;t use, prices, claims about client results, links in a first message, long dashes, blanks you forgot to fill in, and length.</p>
        ) : problems.length ? (
          <ul className="mt-1 divide-y divide-line-soft">
            {problems.map((p, i) => (
              <li key={i} className="py-3">
                <p className="text-[15.5px] font-semibold text-ink">
                  {p.rule}
                  {p.found ? <span className="font-normal text-negative">: {p.found}</span> : null}
                </p>
                <p className="text-[14.5px] text-muted">{p.fix}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[14.5px] text-muted">That doesn&rsquo;t mean it&rsquo;s good. Read it out loud once before you send it.</p>
        )}
      </section>
    </div>
  );
}
