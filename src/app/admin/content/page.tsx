import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { ButtonLink } from "@/components/ui/button";
import { requireInternal } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { kpiValues } from "@/lib/data/owner-kpis";
import { dailyFloor, kpiDef, ukToday } from "@/lib/owner/kpis";
import { OWN_WORKSPACE_SLUG } from "@/lib/owner/own-workspace";
import { KpiInput } from "../_components/kpi-input";

export const metadata: Metadata = { title: "Content" };

/** The owner's own videos, from their own workspace. */
export default async function ContentPage() {
  const admin = await requireInternal("acquisition.view");
  const today = ukToday();
  const [org, values] = await Promise.all([prisma.organization.findUnique({ where: { slug: OWN_WORKSPACE_SLUG }, select: { id: true, slug: true } }), kpiValues(today)]);
  const count = (stage: string[]) => (org ? prisma.contentItem.count({ where: { orgId: org.id, stage: { in: stage } } }) : Promise.resolve(0));
  const [raw, review, ready, scheduled] = await Promise.all([count(["raw", "editing"]), count(["in_review", "changes_requested"]), count(["approved"]), count(["scheduled"])]);
  const base = `/app/${OWN_WORKSPACE_SLUG}`;
  const rows = [
    { title: "Record", detail: "Your scripts and the recorder", href: `${base}/production/recording`, button: "Start recording" },
    { title: "Being edited", detail: raw ? `${raw} videos` : "Nothing in editing", href: `${base}/production`, button: "Open" },
    { title: "Waiting for your OK", detail: review ? `${review} videos` : "Nothing to approve", href: `${base}/approvals`, button: "Open" },
    { title: "Ready to schedule", detail: ready ? `${ready} videos` : "Nothing ready", href: `${base}/distribution`, button: "Open" },
    { title: "Scheduled", detail: scheduled ? `${scheduled} videos` : "Nothing scheduled", href: `${base}/distribution`, button: "Open" },
  ];
  const posts = kpiDef("posts")!;
  return (
    <div className="space-y-6">
      <PageHeader title="Content" description={org ? undefined : "Your own workspace isn't set up here yet, so there is nothing to show."} />
      {org ? (
        <ul className="divide-y divide-line-soft rounded-lg border border-line bg-elevated px-5">
          {rows.map((r) => (
            <li key={r.title} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <div>
                <p className="text-[15.5px] font-semibold text-ink">{r.title}</p>
                <p className="text-[13.5px] text-faint">{r.detail}</p>
              </div>
              <ButtonLink href={r.href} variant="outline">
                {r.button}
              </ButtonLink>
            </li>
          ))}
        </ul>
      ) : null}
      {admin.can("acquisition.manage") ? (
        <section className="rounded-lg border border-line bg-elevated p-5">
          <h2 className="mb-2 text-[14.5px] font-medium text-ink">Posts published today (need {dailyFloor(posts, today) ?? 0})</h2>
          <KpiInput date={today} kpiKey="posts" label={posts.label} value={values[today]?.posts ?? null} />
        </section>
      ) : null}
    </div>
  );
}
