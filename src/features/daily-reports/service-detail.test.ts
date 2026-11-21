import { describe,it,expect } from "vitest";
import { cashInputSchema } from "./policy";
import { serviceDetailText } from "./service-detail";
const service={customerCode:"W0001",benefitLabel:"架空の特典",quantity:2,unitPriceYen:500};
const base={requestKey:"7215fd7b-02b4-456b-bbfc-a65b7718b251",businessDayId:"day",kind:"SERVICE_REFUND",amountYen:1000,description:"店頭で確認した現金返金",occurredAtLocal:"2026-11-22T10:00",service};
describe("structured service refund",()=>{
 it("requires beneficiary, benefit and exact quantity times unit price",()=>{expect(cashInputSchema.safeParse(base).success).toBe(true);for(const change of[{service:undefined},{amountYen:1001},{service:{...service,quantity:0}},{service:{...service,customerCode:""}},{kind:"OTHER_OUT"}])expect(cashInputSchema.safeParse({...base,...change}).success).toBe(false);});
 it("shows legacy records explicitly and refuses malformed structured records",()=>{expect(serviceDetailText(null)).toContain("未記録");expect(()=>serviceDetailText({quantity:2})).toThrow();expect(serviceDetailText({version:1,...service,customerName:"架空会員"})).toBe("架空会員（W0001）／架空の特典／2件×500円");});
});
