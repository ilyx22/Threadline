-- Additive only (23 Dec 2026): sales call review. NOT applied to any deployed database by this change.
ALTER TABLE "SalesCall" ADD COLUMN "transcript" TEXT;
ALTER TABLE "SalesCall" ADD COLUMN "review" TEXT;
ALTER TABLE "SalesCall" ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "SalesCall" ADD COLUMN "recapEmail" TEXT;
