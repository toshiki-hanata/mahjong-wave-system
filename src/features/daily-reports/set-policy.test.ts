import { describe,it,expect } from "vitest";
import { calculateSetCharge,DEFAULT_SET_RATES } from "./set-policy";
const start=new Date("2026-11-20T00:00:00Z");
describe("per-table set billing: each started quarter-hour, no minimum",()=>{
 it.each([[0,0],[1,350],[900000,350],[900001,700],[1800000,700],[3600000,1400],[3600001,1750]])("calculates general rate for %i milliseconds", (ms,yen)=>expect(calculateSetCharge(start,new Date(start.getTime()+ms),DEFAULT_SET_RATES.generalQuarterYen).amountYen).toBe(yen));
 it("uses student 800 yen per hour and keeps overnight duration exact",()=>{expect(calculateSetCharge(start,new Date(start.getTime()+3600000),DEFAULT_SET_RATES.studentQuarterYen).amountYen).toBe(800);expect(calculateSetCharge(new Date("2026-11-20T14:55:00Z"),new Date("2026-11-20T15:10:01Z"),200)).toMatchObject({billedQuarters:2,amountYen:400});});
 it("rejects reversed periods, invalid prices and excessive totals",()=>{expect(()=>calculateSetCharge(start,new Date(start.getTime()-1),350)).toThrow();expect(()=>calculateSetCharge(start,start,0)).toThrow();expect(()=>calculateSetCharge(start,new Date(start.getTime()+200*900000),1000000)).toThrow();});
});
