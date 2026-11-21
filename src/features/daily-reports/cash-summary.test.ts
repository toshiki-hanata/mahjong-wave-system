import { describe, expect, it } from "vitest";
import { summarizeReportCash } from "./cash-summary";
const entry = (kind: string, amountYen: number, voidedAt: Date | null = null) => ({ kind, amountYen, voidedAt });
describe("paper category subtotals are separate from cash-flow totals", () => {
  it("deducts staff returns without including actual payroll payments in member out", () => {
    const result = summarizeReportCash([entry("STAFF_OUT",10000),entry("STAFF_OUT",2000),entry("STAFF_RETURN",5000),entry("PAYROLL_PAID",3000)]);
    expect(result.memberOutYen).toBe(7000); expect(result.payrollPaidYen).toBe(3000); expect(result.totals.STAFF_OUT).toBe(12000);
  });
  it("keeps sales, expenses and service refunds in distinct categories and excludes cancellations", () => {
    const r = summarizeReportCash([entry("SET_SALE",8400),entry("DRINK_SALE",1200),entry("STORE_EXPENSE",800),entry("EVENT_EXPENSE",200),entry("SERVICE_REFUND",500),entry("STORE_EXPENSE",999,new Date())]);
    expect(r.totals).toMatchObject({SET_SALE:8400,DRINK_SALE:1200,STORE_EXPENSE:800,EVENT_EXPENSE:200,SERVICE_REFUND:500,OTHER_IN:0});
  });
  it("fails closed on corrupt stored categories or amounts", () => { expect(()=>summarizeReportCash([entry("unexpected",100)])).toThrow(); expect(()=>summarizeReportCash([entry("DRINK_SALE",NaN)])).toThrow(); expect(()=>summarizeReportCash([entry("DRINK_SALE",-1)])).toThrow(); });
});
