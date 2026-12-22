import type { Metadata } from "next";
import { CalendarDays, ExternalLink } from "lucide-react";
import { requireInternal } from "@/lib/auth/guard";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { RoutinePanel } from "../_components/routine-panel";

export const metadata: Metadata = { title: "Calendar" };

/**
 * The owner's Google Calendar, embedded. Calendly bookings land in the same
 * calendar, so sales calls show here without a separate integration.
 *
 * The calendar id comes from NEXT_PUBLIC_OWNER_CALENDAR_ID. The embed only
 * shows events to a browser signed in to a Google account that can see the
 * calendar; nothing is fetched or stored server-side.
 */
export default async function CalendarPage() {
  await requireInternal("acquisition.view");
  const calendarId = (process.env.NEXT_PUBLIC_OWNER_CALENDAR_ID ?? "").trim();
  const src = calendarId
    ? `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(calendarId)}&ctz=Europe%2FLondon&mode=WEEK`
    : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-eyebrow text-faint">Calendar</p>
          <h1 className="text-section mt-1">This week</h1>
          <p className="mt-2 text-[14px] text-muted">
            Your Google Calendar. Calendly bookings land here too.
          </p>
        </div>
        {calendarId ? (
          <ButtonLink
            href="https://calendar.google.com/calendar/r/week"
            target="_blank"
            rel="noreferrer"
            variant="secondary"
            size="sm"
            iconRight={ExternalLink}
          >
            Open Google Calendar
          </ButtonLink>
        ) : null}
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {src ? (
          <Card className="overflow-hidden">
            <iframe
              title="Owner calendar"
              src={src}
              className="block h-[70vh] min-h-[520px] w-full border-0 bg-white"
              loading="lazy"
            />
          </Card>
        ) : (
          <Card>
            <CardHeader title="Connect your calendar" />
            <CardBody>
              <EmptyState
                compact
                icon={CalendarDays}
                title="No calendar set"
                description={
                  <>
                    In Google Calendar open Settings, pick your calendar, and copy the{" "}
                    <strong>Calendar ID</strong> under &ldquo;Integrate calendar&rdquo;. Set it as{" "}
                    <code className="rounded bg-raised px-1">NEXT_PUBLIC_OWNER_CALENDAR_ID</code>{" "}
                    in the environment and redeploy. Use the calendar Calendly writes bookings to.
                  </>
                }
              />
            </CardBody>
          </Card>
        )}

        <aside className="space-y-6">
          <RoutinePanel showLink />
        </aside>
      </div>
    </div>
  );
}
