import Link from "next/link";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { routineToday } from "@/lib/data/owner-kpis";
import { ukToday } from "@/lib/owner/kpis";
import { currentBlock, ukTimeNow } from "@/lib/owner/routine";
import { RoutineChecklist } from "./routine-checklist";

const KIND_LABEL = { weekday: "Weekday", saturday: "Saturday", sunday: "Sunday" } as const;

/** Today's routine as a card. Used on Today, KPIs and Calendar. */
export async function RoutinePanel({ date, showLink }: { date?: string; showLink?: boolean }) {
  const today = ukToday();
  const day = date ?? today;
  const routine = await routineToday(day);
  const current = day === today ? currentBlock(routine.rows, ukTimeNow()) : null;

  return (
    <Card>
      <CardHeader
        title={day === today ? "Today's routine" : `Routine for ${day}`}
        description={`${KIND_LABEL[routine.kind]} · UK times`}
        action={
          showLink ? (
            <Link href="/admin/kpis" className="text-[12.5px] text-accent hover:underline">
              KPIs
            </Link>
          ) : null
        }
      />
      <CardBody>
        <RoutineChecklist date={day} rows={routine.rows} upcoming={routine.upcoming} current={current} />
      </CardBody>
    </Card>
  );
}
