import { type CashKind } from "./policy";
export function paperReportSummary(freeRevenueYen:number,totals:Readonly<Record<CashKind,number>>){
 const salesYen=freeRevenueYen+totals.SET_SALE+totals.DRINK_SALE+totals.OTHER_SALE,incomeYen=salesYen+totals.GUEST_RETURN+totals.OTHER_IN,memberOutYen=totals.STAFF_OUT-totals.STAFF_RETURN,expensesYen=memberOutYen+totals.STORE_EXPENSE+totals.EVENT_EXPENSE+totals.SERVICE_REFUND+totals.GUEST_OUT+totals.OTHER_OUT;
 return{salesYen,incomeYen,memberOutYen,expensesYen,balanceYen:incomeYen-expensesYen,payrollPaidYen:totals.PAYROLL_PAID};
}
