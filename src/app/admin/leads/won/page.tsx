import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/page-header";
import { requireInternal } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { wonLead } from "@/lib/won/won";
import { WonForm } from "./won-form";

export const metadata: Metadata = { title: "They said yes" };

export default async function WonPage({ searchParams }: { searchParams: Promise<{ application?: string; prospect?: string }> }) {
  await requireInternal("admin.clients.manage");
  const q = await searchParams;
  const lead = await wonLead({ applicationId: q.application, prospectId: q.prospect });
  if (!lead) notFound();
  if (lead.orgId) {
    const week = await prisma.weekOne.findUnique({ where: { orgId: lead.orgId }, select: { id: true } });
    redirect(week ? `/admin/clients/${lead.orgId}/week-one` : `/admin/clients/${lead.orgId}`);
  }
  return (
    <div className="space-y-6">
      <PageHeader title={`${lead.name || lead.company} said yes`} description="Fill this in before you hang up. It makes their account and lays out the first week, with a date on everything. Nothing is sent to them." />
      <WonForm lead={{ applicationId: lead.applicationId, prospectId: lead.prospectId, name: lead.name, company: lead.company, email: lead.email }} />
      <Link href="/admin/leads" className="inline-block text-[14px] text-accent underline underline-offset-4">
        Not yet, back to Leads
      </Link>
    </div>
  );
}
