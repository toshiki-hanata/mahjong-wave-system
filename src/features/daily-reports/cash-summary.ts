import { CASH_KINDS, ReportError, type CashKind } from "./policy";
export type CashSummaryEntry = { kind: string; amountYen: number; voidedAt: Date | null };
export function summarizeReportCash(entries: readonly CashSummaryEntry[]) {
  const totals = Object.fromEntries(Object.keys(CASH_KINDS).map(kind => [kind, 0])) as Record<CashKind, number>;
  for (const entry of entries) {
    if (entry.voidedAt) continue;
    if (!Object.hasOwn(CASH_KINDS, entry.kind) || !Number.isSafeInteger(entry.amountYen) || entry.amountYen < 1) throw new ReportError("入出金の区分または金額を確認してください。");
    totals[entry.kind as CashKind] += entry.amountYen;
    if (!Number.isSafeInteger(totals[entry.kind as CashKind])) throw new ReportError("集計できる金額の上限を超えています。");
  }
  return { totals, memberOutYen: totals.STAFF_OUT - totals.STAFF_RETURN, payrollPaidYen: totals.PAYROLL_PAID };
}
