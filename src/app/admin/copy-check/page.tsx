import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/page-header";
import { requireInternal } from "@/lib/auth/guard";
import { CopyChecker } from "./copy-checker";

export const metadata: Metadata = { title: "Check my words" };

export default async function CopyCheckPage() {
  await requireInternal("acquisition.view");
  return (
    <div className="space-y-6">
      <PageHeader title="Check my words" description="Paste anything before you send it. It checks our rules as you type. Nothing is saved or sent." />
      <CopyChecker />
    </div>
  );
}
