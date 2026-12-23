-- Additive only (23 Dec 2026): the date the client sees for the next filming session. NOT applied to any deployed database by this change.
ALTER TABLE "Organization" ADD COLUMN "nextFilmingAt" TIMESTAMP(3);
