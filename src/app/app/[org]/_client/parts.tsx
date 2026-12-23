import type { ReactNode } from "react";

/** Small shared pieces of the client's pages. */
export const card = "rounded-[22px] border border-line bg-elevated p-5 sm:p-7";

export function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <header>
      <h1 className="font-[family-name:var(--font-editorial)] text-[40px] leading-[1.05] text-ink sm:text-[54px]">{children}</h1>
      {sub ? <p className="mt-2 text-[17px] leading-relaxed text-muted">{sub}</p> : null}
    </header>
  );
}

export function Stuck() {
  return (
    <section className="px-1 pt-2">
      <h2 className="text-[16px] font-semibold text-ink">Stuck, or got a question?</h2>
      <p className="text-[15.5px] text-muted">Message Ilyas in Slack. You&rsquo;ll hear back within one working day.</p>
    </section>
  );
}
