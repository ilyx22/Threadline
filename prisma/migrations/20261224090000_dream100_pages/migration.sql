-- Additive only (24 Dec 2026): one private page per Dream 100 person, with open tracking.
CREATE TABLE "ProspectPage" (
    "id" TEXT NOT NULL,
    "prospectId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "noticed" TEXT,
    "links" JSONB NOT NULL DEFAULT '[]',
    "content" JSONB,
    "videoUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "opens" INTEGER NOT NULL DEFAULT 0,
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "playedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProspectPage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProspectPage_prospectId_key" ON "ProspectPage"("prospectId");
CREATE UNIQUE INDEX "ProspectPage_token_key" ON "ProspectPage"("token");
ALTER TABLE "ProspectPage" ADD CONSTRAINT "ProspectPage_prospectId_fkey" FOREIGN KEY ("prospectId") REFERENCES "Prospect"("id") ON DELETE CASCADE ON UPDATE CASCADE;
