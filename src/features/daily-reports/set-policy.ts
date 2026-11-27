import { z } from "zod";
import { ReportError } from "./policy";
export const DEFAULT_SET_RATES=Object.freeze({generalQuarterYen:350,studentQuarterYen:200,revision:0});
const id=z.string().min(1).max(200),reason=z.string().trim().min(1).max(300),localTime=z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/);
export const setRateInput=z.object({requestKey:z.uuid(),expectedRevision:z.number().int().min(0),generalQuarterYen:z.number().int().min(1).max(1000000),studentQuarterYen:z.number().int().min(1).max(1000000),reason});
export const setEntryInput=z.object({requestKey:z.uuid(),businessDayId:id,mahjongTableId:id,representativeName:z.string().trim().min(1).max(80).refine(v=>!/[\u0000-\u001f\u007f]/.test(v)),rateClass:z.enum(["GENERAL","STUDENT"]),startedAtLocal:localTime,endedAtLocal:localTime,expectedRateRevision:z.number().int().min(0),headcount:z.number().int().min(1).max(1000).optional(),description:reason});
export const voidSetInput=z.object({requestKey:z.uuid(),businessDayId:id,entryId:id,reason});
export function calculateSetCharge(start:Date,end:Date,quarterPriceYen:number){
 const durationMs=end.getTime()-start.getTime();if(!Number.isSafeInteger(durationMs)||durationMs<0||!Number.isSafeInteger(quarterPriceYen)||quarterPriceYen<1||quarterPriceYen>1000000)throw new ReportError("セット利用の日時と単価を確認してください。");
 const billedQuarters=Math.ceil(durationMs/900000);if(billedQuarters>Math.floor(100000000/quarterPriceYen))throw new ReportError("セット料金の記録上限です。日時と単価を確認してください。");
 return{durationMs,billedQuarters,amountYen:billedQuarters*quarterPriceYen};
}
export function formatSetDuration(ms:number){if(!Number.isSafeInteger(ms)||ms<0)throw new ReportError();const hours=Math.floor(ms/3600000),minutes=Math.floor((ms%3600000)/60000),seconds=Number(((ms%60000)/1000).toFixed(3));return hours+"時間"+minutes+"分"+seconds+"秒";}
