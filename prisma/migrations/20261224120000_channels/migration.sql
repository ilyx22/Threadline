-- Additive only (24 Dec 2026): LinkedIn requests, cold calls, and a clip on a Dream 100 page.
ALTER TABLE "Prospect"
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "linkedinUrl" TEXT,
  ADD COLUMN "usState" TEXT,
  ADD COLUMN "engagedWith" TEXT,
  ADD COLUMN "noContactAt" TIMESTAMP(3),
  ADD COLUMN "liRequestedAt" TIMESTAMP(3),
  ADD COLUMN "liAcceptedAt" TIMESTAMP(3),
  ADD COLUMN "liWithdrawnAt" TIMESTAMP(3);
CREATE INDEX "Prospect_phone_idx" ON "Prospect"("phone");
CREATE INDEX "Prospect_liRequestedAt_idx" ON "Prospect"("liRequestedAt");

ALTER TABLE "OutreachEvent"
  ADD COLUMN "note" TEXT,
  ADD COLUMN "angle" TEXT,
  ADD COLUMN "seconds" INTEGER;

ALTER TABLE "ProspectPage" ADD COLUMN "clipUrl" TEXT;

CREATE TABLE "SetupTick" (
    "key" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SetupTick_pkey" PRIMARY KEY ("key")
);
