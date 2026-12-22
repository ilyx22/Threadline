/**
 * Import a sweep CSV straight into Prospects (same logic as the admin "Import Instagram batch" upload).
 * Usage: DATABASE_URL=... npx tsx scripts/research/ig_import.ts path/to/leads.csv
 * Called automatically by ig_sweep.py --import. Prints counts only.
 */
import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { parseIgBatch } from "@/lib/owner/ig-batch";
import { importIgRows } from "@/lib/owner/ig-import";

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: ig_import.ts <leads.csv>");
  const parsed = parseIgBatch(readFileSync(file, "utf8"));
  const db = new PrismaClient();
  try {
    const { created, existing } = await importIgRows(db, parsed.rows);
    await db.auditLog
      .create({ data: { action: "prospect.import_instagram", entityType: "Prospect", summary: `Weekly sweep import: ${created} new, ${existing} already there` } })
      .catch(() => undefined);
    console.log(`IMPORTED ${created} new | ${existing} already in Prospects | ${parsed.skipped.length} rows skipped`);
  } finally {
    await db.$disconnect();
  }
}
main().catch((e) => {
  console.error("import failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
