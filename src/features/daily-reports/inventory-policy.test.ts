import { describe,it,expect } from "vitest";
import { signedStockQuantity,validateStockTimeline,stockInput } from "./inventory-policy";
const point=(id:string,hour:number,delta:number)=>({id,occurredAt:new Date("2026-11-20T"+String(hour).padStart(2,"0")+":00:00Z"),createdAt:new Date("2026-11-21T00:00:00Z"),signedQuantity:delta});
describe("inventory timeline and input boundaries",()=>{
 it("keeps stock in chronological order rather than input order",()=>expect(validateStockTimeline([point("sale",12,-3),point("in",10,10)])).toBe(7));
 it("rejects backdated negative stock even when the final balance would be positive",()=>expect(()=>validateStockTimeline([point("in",12,10),point("sale",10,-2)])).toThrow());
 it("rejects cancelling incoming stock required by a later sale",()=>expect(()=>validateStockTimeline([point("sale",12,-3)])).toThrow());
 it("rejects corrupt or excessive quantities",()=>{expect(()=>validateStockTimeline([point("bad",10,NaN)])).toThrow();expect(()=>validateStockTimeline([point("big",10,1000001)])).toThrow();});
 it("signs receipts and adjustments separately from sales, usage and waste",()=>{expect(signedStockQuantity("IN",3)).toBe(3);expect(signedStockQuantity("ADJUST_IN",3)).toBe(3);for(const kind of["SALE","USE","WASTE","ADJUST_OUT"]as const)expect(signedStockQuantity(kind,3)).toBe(-3);});
 it("requires bounded quantities, revisions and sale amounts",()=>{const input={requestKey:"3f16c6dc-f582-4d22-9520-7f47ce2ed391",businessDayId:"day",productId:"item",expectedRevision:1,kind:"SALE",quantity:2,unitPriceYen:500,occurredAtLocal:"2026-11-22T10:00",description:"架空販売"};expect(stockInput.safeParse(input).success).toBe(true);for(const change of[{quantity:0},{quantity:1.5},{quantity:1000000,unitPriceYen:1000000},{expectedRevision:0}])expect(stockInput.safeParse({...input,...change}).success).toBe(false);});
});
