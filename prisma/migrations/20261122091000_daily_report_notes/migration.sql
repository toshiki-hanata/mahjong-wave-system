BEGIN;
CREATE TABLE "DailyReportNote" ("id" TEXT NOT NULL PRIMARY KEY,"storeId" TEXT NOT NULL,"businessDayId" TEXT NOT NULL,"revision" INTEGER NOT NULL CHECK ("revision">0),"responsibleStaffId" TEXT NOT NULL,"responsibleName" TEXT NOT NULL,"recordedByStaffId" TEXT NOT NULL,"recordedByName" TEXT NOT NULL,"memo" VARCHAR(2000) NOT NULL,"confirmed" BOOLEAN NOT NULL DEFAULT false,"reason" VARCHAR(300) NOT NULL,"createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "DailyReportNote_storeId_businessDayId_revision_key" ON "DailyReportNote" ("storeId","businessDayId","revision");
ALTER TABLE "DailyReportNote" ADD CONSTRAINT "DailyReportNote_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyReportNote" ADD CONSTRAINT "DailyReportNote_storeId_businessDayId_fkey" FOREIGN KEY ("storeId","businessDayId") REFERENCES "BusinessDay"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyReportNote" ADD CONSTRAINT "DailyReportNote_storeId_responsibleStaffId_fkey" FOREIGN KEY ("storeId","responsibleStaffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyReportNote" ADD CONSTRAINT "DailyReportNote_storeId_recordedByStaffId_fkey" FOREIGN KEY ("storeId","recordedByStaffId") REFERENCES "Staff"("storeId","id") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
