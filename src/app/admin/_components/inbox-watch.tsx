"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

/** Keeps an open tab honest: checks once a minute and refreshes when someone new is waiting. */
export function InboxWatch({ waiting }: { waiting: number }) {
  const router = useRouter();
  const seen = React.useRef(waiting);
  React.useEffect(() => {
    seen.current = waiting;
  }, [waiting]);
  React.useEffect(() => {
    const t = setInterval(async () => {
      try {
        const r = await fetch("/api/admin/inbox-watch", { cache: "no-store" });
        if (!r.ok) return;
        const { waiting: now } = (await r.json()) as { waiting: number };
        if (now !== seen.current) {
          seen.current = now;
          router.refresh();
        }
      } catch {
        /* offline: try again next minute */
      }
    }, 60_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
