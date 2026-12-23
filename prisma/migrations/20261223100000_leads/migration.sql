-- Additive only (23 Dec 2026): the Leads page. NOT applied to any deployed database by this change.
ALTER TABLE "Application" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'site';
ALTER TABLE "Application" ADD COLUMN "phone" TEXT;
ALTER TABLE "Application" ADD COLUMN "marketingSpend" TEXT;
ALTER TABLE "Application" ADD COLUMN "startWhen" TEXT;
ALTER TABLE "Application" ADD COLUMN "followers" TEXT;
ALTER TABLE "Application" ADD COLUMN "fit" TEXT;
ALTER TABLE "Application" ADD COLUMN "roadmapAt" TIMESTAMP(3);
ALTER TABLE "Application" ADD COLUMN "roadmapHow" TEXT;
ALTER TABLE "Application" ADD COLUMN "emailState" TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE "Application" ADD COLUMN "emailStateAt" TIMESTAMP(3);
ALTER TABLE "Application" ADD COLUMN "recheckAt" TIMESTAMP(3);
CREATE INDEX "Application_fit_recheckAt_idx" ON "Application"("fit", "recheckAt");

CREATE TABLE "LeadEvent" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "text" TEXT NOT NULL,
    "key" TEXT,

    CONSTRAINT "LeadEvent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LeadEvent_applicationId_key_key" ON "LeadEvent"("applicationId", "key");
CREATE INDEX "LeadEvent_applicationId_at_idx" ON "LeadEvent"("applicationId", "at");
ALTER TABLE "LeadEvent" ADD CONSTRAINT "LeadEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;
