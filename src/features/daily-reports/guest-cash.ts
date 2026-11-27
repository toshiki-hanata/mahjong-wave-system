import { z } from "zod";
import { ReportError } from "./policy";
const snapshot=z.object({version:z.literal(1),customerName:z.string().min(1).max(1000),customerCode:z.string().min(1).max(100)});
export function guestDetail(value:unknown){const parsed=snapshot.safeParse(value);if(!parsed.success)throw new ReportError("ゲストアウトの保存内容を確認してください。");return parsed.data;}
export function summarizeGuestCash(rows:readonly {kind:string;amountYen:number;customerId:string|null;guestDetails:unknown;voidedAt:Date|null}[]){
 const people=new Map<string,{customerId:string;name:string;customerCode:string;outYen:number;returnedYen:number;balanceYen:number}>();
 for(const row of rows){if(row.voidedAt||(row.kind!=="GUEST_OUT"&&row.kind!=="GUEST_RETURN"))continue;if(!row.customerId)throw new ReportError("ゲストの対象会員を確認してください。");const d=guestDetail(row.guestDetails),person=people.get(row.customerId)??{customerId:row.customerId,name:d.customerName,customerCode:d.customerCode,outYen:0,returnedYen:0,balanceYen:0};if(row.kind==="GUEST_OUT")person.outYen+=row.amountYen;else person.returnedYen+=row.amountYen;person.balanceYen=person.outYen-person.returnedYen;people.set(row.customerId,person);}
 const result=[...people.values()];if(result.some(p=>p.balanceYen<0))throw new ReportError("ゲストの戻しと出金を照合してください。");return result;
}
