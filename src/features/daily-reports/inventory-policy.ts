import { z } from "zod";
import { ReportError } from "./policy";
export const productCategory = z.enum(["DRINK","TOBACCO","OTHER"]);
export const stockKinds = { IN:"入庫・開始在庫", SALE:"販売", USE:"使用", WASTE:"廃棄", ADJUST_IN:"棚卸し調整（増）", ADJUST_OUT:"棚卸し調整（減）" } as const;
const id=z.string().min(1).max(200),reason=z.string().trim().min(1).max(300);
export const productInput=z.object({requestKey:z.uuid(),id:id.optional(),expectedRevision:z.number().int().min(1).optional(),name:z.string().trim().min(1).max(80).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)),category:productCategory,unitPriceYen:z.number().int().min(1).max(1000000),targetQuantity:z.number().int().min(0).max(1000000),isActive:z.boolean(),reason});
export const stockInput=z.object({requestKey:z.uuid(),businessDayId:id,productId:id,expectedRevision:z.number().int().min(1),kind:z.enum(["IN","SALE","USE","WASTE","ADJUST_IN","ADJUST_OUT"]),quantity:z.number().int().min(1).max(1000000),unitPriceYen:z.number().int().min(1).max(1000000),occurredAtLocal:z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/),description:reason}).refine(v=>v.kind!=="SALE"||v.quantity*v.unitPriceYen<=100000000,"販売金額の上限です。");
export const voidStockInput=z.object({requestKey:z.uuid(),businessDayId:id,entryId:id,expectedRevision:z.number().int().min(1),reason});
export function signedStockQuantity(kind:keyof typeof stockKinds,quantity:number){return kind==="IN"||kind==="ADJUST_IN"?quantity:-quantity;}
export type StockPoint={id:string;occurredAt:Date;createdAt:Date;signedQuantity:number};
export function validateStockTimeline(points:readonly StockPoint[]):number{
 const sorted=[...points].sort((a,b)=>a.occurredAt.getTime()-b.occurredAt.getTime()||a.createdAt.getTime()-b.createdAt.getTime()||a.id.localeCompare(b.id));let balance=0;
 for(const p of sorted){if(!Number.isFinite(p.occurredAt.getTime())||!Number.isFinite(p.createdAt.getTime())||!Number.isSafeInteger(p.signedQuantity)||p.signedQuantity===0)throw new ReportError("在庫明細を確認してください。");balance+=p.signedQuantity;if(balance<0||balance>1000000)throw new ReportError("過去からの在庫が不足するか、在庫上限を超えます。日時と数量を確認してください。");}
 return balance;
}
