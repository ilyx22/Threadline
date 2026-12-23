-- Additive only (23 Dec 2026): the first week, laid out by the "Won" button. NOT applied to any deployed database by this change.
CREATE TABLE "WeekOne" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "wonAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "setupCallAt" TIMESTAMP(3) NOT NULL,
    "sessionAt" TIMESTAMP(3) NOT NULL,
    "clientEmail" TEXT NOT NULL,
    "payment" TEXT NOT NULL,
    "phoneModel" TEXT,
    "kitAddress" TEXT,
    "accounts" TEXT,
    "slackPeople" TEXT,
    "firstWin" TEXT,
    "note" TEXT NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WeekOne_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WeekOne_orgId_key" ON "WeekOne"("orgId");
ALTER TABLE "WeekOne" ADD CONSTRAINT "WeekOne_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The December 2026 offer: $3,750 a month, six months. Existing offers and engagements are untouched.
INSERT INTO "OfferTemplate" ("id", "key", "name", "description", "currency", "setupFeeMinor", "periodFeeMinor", "periodDays", "initialPeriods", "entitlements", "active", "version", "updatedAt")
VALUES ('offer_monthly_usd_v1', 'monthly_usd', 'Threadline, six months', 'Six 30-day months, then month to month.', 'USD', 0, 375000, 30, 6, '{}', true, 1, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
