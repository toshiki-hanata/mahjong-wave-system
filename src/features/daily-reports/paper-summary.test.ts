import { describe,it,expect } from "vitest";
import { summarizeReportCash } from "./cash-summary";
import { paperReportSummary } from "./paper-summary";
import { summarizeGuestCash } from "./guest-cash";
import { cashInputSchema } from "./policy";
const entry=(kind:string,amountYen:number)=>({kind,amountYen,voidedAt:null});
describe("paper totals exclude salary and guest balances stay separate",()=>{
 it("uses net staff out and guest return/out without including salary in paper expenditure",()=>{const cash=summarizeReportCash([entry("SET_SALE",1400),entry("DRINK_SALE",1000),entry("OTHER_SALE",500),entry("GUEST_OUT",5000),entry("GUEST_RETURN",3000),entry("OTHER_IN",100),entry("OTHER_OUT",200),entry("STAFF_OUT",10000),entry("STAFF_RETURN",5000),entry("PAYROLL_PAID",4000),entry("STORE_EXPENSE",300),entry("EVENT_EXPENSE",400),entry("SERVICE_REFUND",500)]),p=paperReportSummary(2500,cash.totals);expect(p).toMatchObject({salesYen:5400,incomeYen:8500,memberOutYen:5000,expensesYen:11400,balanceYen:-2900,payrollPaidYen:4000});});
 it("requires a guest customer code and forbids customer codes on unrelated cash",()=>{const base={requestKey:"f8ef56d2-6d94-4e6d-b011-16b33ebee854",businessDayId:"day",kind:"GUEST_OUT",amountYen:1000,description:"架空出金",occurredAtLocal:"2026-11-28T10:00"};expect(cashInputSchema.safeParse(base).success).toBe(false);expect(cashInputSchema.safeParse({...base,customerCode:"W1"}).success).toBe(true);expect(cashInputSchema.safeParse({...base,kind:"OTHER_IN",customerCode:"W1"}).success).toBe(false);});
 it("groups by stable customer id and excludes cancellations",()=>{const base={customerId:"c1",guestDetails:{version:1,customerName:"架空客",customerCode:"W1"},voidedAt:null};const rows=summarizeGuestCash([{...base,kind:"GUEST_OUT",amountYen:5000},{...base,kind:"GUEST_RETURN",amountYen:3000},{...base,kind:"GUEST_OUT",amountYen:999,voidedAt:new Date()}]);expect(rows).toEqual([{customerId:"c1",name:"架空客",customerCode:"W1",outYen:5000,returnedYen:3000,balanceYen:2000}]);expect(()=>summarizeGuestCash([{...base,kind:"GUEST_RETURN",amountYen:1}])).toThrow();});
});
