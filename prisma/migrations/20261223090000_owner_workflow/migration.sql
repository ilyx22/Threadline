-- Additive only (23 Dec 2026): owner inbox, reply timers and counted outreach.
-- NOT applied to any deployed database by this change.
ALTER TABLE "Inquiry" ADD COLUMN "category" TEXT;
ALTER TABLE "Inquiry" ADD COLUMN "leadScore" INTEGER;
ALTER TABLE "Inquiry" ADD COLUMN "inboxSignals" TEXT;
ALTER TABLE "Inquiry" ADD COLUMN "prospectId" TEXT;
ALTER TABLE "Inquiry" ADD COLUMN "answeredAt" TIMESTAMP(3);

ALTER TABLE "Prospect" ADD COLUMN "outreachStep" TEXT;
ALTER TABLE "Prospect" ADD COLUMN "outreachCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "OutreachEvent" (
    "id" TEXT NOT NULL,
    "prospectId" TEXT,
    "inquiryId" TEXT,
    "method" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "kpis" TEXT NOT NULL DEFAULT '[]',
    "day" DATE NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "before" TEXT NOT NULL DEFAULT '{}',
    "after" TEXT NOT NULL DEFAULT '{}',
    "touchId" TEXT,
    "byId" TEXT,
    "undoneAt" TIMESTAMP(3),

    CONSTRAINT "OutreachEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "OutreachEvent_day_idx" ON "OutreachEvent"("day");
CREATE INDEX "OutreachEvent_prospectId_at_idx" ON "OutreachEvent"("prospectId", "at");
ALTER TABLE "OutreachEvent" ADD CONSTRAINT "OutreachEvent_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
