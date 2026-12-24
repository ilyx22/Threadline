import type { PrismaClient } from "@prisma/client";
import { cleanText, cleanUrl } from "@/lib/text/clean";
import type { IgRow } from "@/lib/owner/ig-batch";
import { stopList } from "@/lib/owner/stop-list";
import { addDaysYmd, igDmFloor, isWeekday, ukToday, ymdToDate } from "@/lib/owner/kpis";

/**
 * Creates "to DM" Instagram prospects from sweep rows, deduped by handle, with due
 * dates spread over weekdays at the day's ramp (10, then 15). Never contacts anyone.
 * Shared by the admin upload and the weekly sweep (scripts/research/ig_import.ts).
 */
function nextWeekday(ymd: string): string {
  let d = ymd;
  while (!isWeekday(d)) d = addDaysYmd(d, 1);
  return d;
}

export async function importIgRows(db: PrismaClient, rows: IgRow[]): Promise<{ created: number; existing: number; stopped: number }> {
  const existing = new Set(
    (await db.prospect.findMany({ where: { igHandle: { in: rows.map((r) => r.handle) } }, select: { igHandle: true } })).map(
      (p) => p.igHandle,
    ),
  );
  const isStopped = await stopList(db);
  const unknown = rows.filter((r) => !existing.has(r.handle));
  const allowed = unknown.filter((r) => !isStopped({ name: r.name, company: r.firm, igHandle: r.handle, website: r.site }));
  const fresh = allowed.sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));

  const now = new Date();
  const today = ukToday();
  let day = nextWeekday(today);
  let usedToday = await db.prospect.count({
    where: { igStage: "to_dm", nextActionDueAt: { gte: ymdToDate(day), lt: ymdToDate(addDaysYmd(day, 1)) } },
  });

  let created = 0;
  for (const row of fresh) {
    while (usedToday >= (igDmFloor(day) ?? 10)) {
      day = nextWeekday(addDaysYmd(day, 1));
      usedToday = await db.prospect.count({
        where: { igStage: "to_dm", nextActionDueAt: { gte: ymdToDate(day), lt: ymdToDate(addDaysYmd(day, 1)) } },
      });
    }
    const meta = [row.score && `score ${row.score}`, row.followers && `${row.followers} followers`, row.tag].filter(Boolean).join(" · ");
    await db.prospect.create({
      data: {
        company: cleanText(row.firm || row.name || `@${row.handle}`, 200),
        contactName: row.name ? cleanText(row.name, 200) : null,
        website: cleanUrl(row.site ? (/^https?:/i.test(row.site) ? row.site : `https://${row.site}`) : null),
        channel: "instagram",
        sourceNote: cleanText(`Instagram sweep ${today}: ${row.url}${meta ? ` (${meta})` : ""}`, 500),
        igHandle: row.handle,
        igDetail: row.detail ? cleanText(row.detail, 500) : null,
        igStage: "to_dm",
        igStageAt: now,
        igImportedAt: now,
        nextAction: "Send Instagram opener",
        nextActionDueAt: new Date(`${day}T12:00:00.000Z`),
      },
    });
    usedToday++;
    created++;
  }
  return { created, existing: existing.size, stopped: unknown.length - allowed.length };
}
