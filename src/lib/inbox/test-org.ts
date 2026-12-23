import { prisma } from "@/lib/db/client";

/**
 * Tests only. The internal workspace on an empty database, shared by test files
 * that run side by side: one file must never delete it under another.
 */
export async function sharedInternalOrg(): Promise<string> {
  const slug = "qa-internal-shared";
  try {
    return (await prisma.organization.upsert({ where: { slug }, create: { slug, name: "QA Internal", kind: "internal", synthetic: true }, update: {} })).id;
  } catch {
    return (await prisma.organization.findUniqueOrThrow({ where: { slug } })).id;
  }
}
