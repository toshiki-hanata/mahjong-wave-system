BEGIN;
ALTER TABLE "DailyReportCashEntry" ADD COLUMN "guestDetails" JSONB;
ALTER TABLE "DailyReportCashEntry" DROP CONSTRAINT "DailyReportCashEntry_values_check";
ALTER TABLE "DailyReportCashEntry" ADD CONSTRAINT "DailyReportCashEntry_values_check" CHECK ("amountYen" BETWEEN 1 AND 100000000 AND "kind" IN ('SET_SALE','DRINK_SALE','OTHER_SALE','OTHER_IN','STAFF_OUT','STAFF_RETURN','PAYROLL_PAID','STORE_EXPENSE','EVENT_EXPENSE','SERVICE_REFUND','OTHER_OUT','GUEST_OUT','GUEST_RETURN') AND (("kind" IN ('STAFF_OUT','STAFF_RETURN','PAYROLL_PAID')) = ("workerId" IS NOT NULL)) AND (("voidedAt" IS NULL) = ("voidReason" IS NULL)));
ALTER TABLE "DailyReportCashEntry" ADD CONSTRAINT "DailyReportCashEntry_guest_details_check" CHECK (CASE WHEN "kind" IN ('GUEST_OUT','GUEST_RETURN') THEN "customerId" IS NOT NULL AND "guestDetails" IS NOT NULL AND jsonb_typeof("guestDetails")='object' ELSE "guestDetails" IS NULL END);
COMMIT;
