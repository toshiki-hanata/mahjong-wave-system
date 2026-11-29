BEGIN;
CREATE TABLE "StaffSchedule" (
 "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "staffId" TEXT NOT NULL,
 "businessDate" VARCHAR(10) NOT NULL, "startedAt" TIMESTAMPTZ(3) NOT NULL, "endedAt" TIMESTAMPTZ(3) NOT NULL,
 "autoJoin" BOOLEAN NOT NULL DEFAULT true, "cancelledAt" TIMESTAMPTZ(3), "importedShiftId" TEXT,
 "revision" INTEGER NOT NULL DEFAULT 1, "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMPTZ(3) NOT NULL,
 CONSTRAINT "StaffSchedule_pkey" PRIMARY KEY ("id"),
 CONSTRAINT "StaffSchedule_times_check" CHECK ("endedAt" > "startedAt" AND "endedAt" <= "startedAt" + INTERVAL '24 hours'),
 CONSTRAINT "StaffSchedule_values_check" CHECK ("revision" > 0 AND "businessDate" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
);
CREATE UNIQUE INDEX "StaffSchedule_storeId_id_key" ON "StaffSchedule"("storeId","id");
CREATE UNIQUE INDEX "StaffSchedule_storeId_importedShiftId_key" ON "StaffSchedule"("storeId","importedShiftId");
CREATE INDEX "StaffSchedule_storeId_businessDate_startedAt_idx" ON "StaffSchedule"("storeId","businessDate","startedAt");
CREATE INDEX "StaffSchedule_storeId_staffId_startedAt_idx" ON "StaffSchedule"("storeId","staffId","startedAt");
ALTER TABLE "StaffSchedule" ADD CONSTRAINT "StaffSchedule_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffSchedule" ADD CONSTRAINT "StaffSchedule_storeId_staffId_fkey" FOREIGN KEY ("storeId","staffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffSchedule" ADD CONSTRAINT "StaffSchedule_storeId_importedShiftId_fkey" FOREIGN KEY ("storeId","importedShiftId") REFERENCES "DailyReportShift"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE TABLE "StaffScheduleRequest" (
 "id" TEXT NOT NULL, "storeId" TEXT NOT NULL, "staffId" TEXT NOT NULL,
 "requestKey" VARCHAR(36) NOT NULL, "operation" VARCHAR(24) NOT NULL, "inputHash" VARCHAR(64) NOT NULL, "entityIds" JSONB NOT NULL,
 "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "StaffScheduleRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffScheduleRequest_storeId_requestKey_key" ON "StaffScheduleRequest"("storeId","requestKey");
ALTER TABLE "StaffScheduleRequest" ADD CONSTRAINT "StaffScheduleRequest_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StaffScheduleRequest" ADD CONSTRAINT "StaffScheduleRequest_storeId_staffId_fkey" FOREIGN KEY ("storeId","staffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
