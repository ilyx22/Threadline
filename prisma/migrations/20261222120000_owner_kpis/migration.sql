-- Owner KPIs and daily routine ticks (additive).
CREATE TABLE "OwnerKpiEntry" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OwnerKpiEntry_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OwnerKpiEntry_date_key_key" ON "OwnerKpiEntry"("date", "key");
CREATE INDEX "OwnerKpiEntry_date_idx" ON "OwnerKpiEntry"("date");

CREATE TABLE "OwnerRoutineTick" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "key" TEXT NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OwnerRoutineTick_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OwnerRoutineTick_date_key_key" ON "OwnerRoutineTick"("date", "key");
CREATE INDEX "OwnerRoutineTick_date_idx" ON "OwnerRoutineTick"("date");
