BEGIN;
ALTER TABLE "DailyReportCashEntry" ADD COLUMN "customerId" TEXT, ADD COLUMN "serviceDetails" JSONB;
CREATE INDEX "DailyReportCashEntry_storeId_customerId_idx" ON "DailyReportCashEntry" ("storeId", "customerId");
ALTER TABLE "DailyReportCashEntry" ADD CONSTRAINT "DailyReportCashEntry_storeId_customerId_fkey" FOREIGN KEY ("storeId", "customerId") REFERENCES "Customer"("storeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DailyReportCashEntry" ADD CONSTRAINT "DailyReportCashEntry_service_details_check" CHECK ("serviceDetails" IS NULL OR ("kind" = 'SERVICE_REFUND' AND "customerId" IS NOT NULL AND jsonb_typeof("serviceDetails") = 'object'));
COMMIT;
