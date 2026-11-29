import "server-only";
import { createHmac,timingSafeEqual,randomUUID } from "node:crypto";
import { z } from "zod";
import { planRow,ScheduleError } from "./policy";
export type ScheduleActor={storeId:string;staffId:string;sessionVersion:number};
const payloadSchema=z.object({version:z.literal(1),storeId:z.string(),staffId:z.string(),sessionVersion:z.number().int(),expires:z.number().int(),requestKey:z.uuid(),rows:z.array(planRow).min(1).max(500)}).strict();
function key(){const k=process.env.SESSION_SECRET;if(!k||k.length<32)throw new ScheduleError("取込確認の安全設定を確認してください。");return k;}
function mac(s:string){return createHmac("sha256",key()).update("staff-schedule-csv-v1:"+s).digest();}
export function signPreview(rows:z.infer<typeof planRow>[],actor:ScheduleActor){const payload=payloadSchema.parse({version:1,...actor,expires:Date.now()+600000,requestKey:randomUUID(),rows}),body=Buffer.from(JSON.stringify(payload)).toString("base64url");return body+"."+mac(body).toString("base64url");}
export function readPreview(token:string,actor:ScheduleActor){
 try{if(token.length>750000)throw Error();const parts=token.split(".");if(parts.length!==2)throw Error();const supplied=Buffer.from(parts[1],"base64url"),expected=mac(parts[0]);if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))throw Error();
 const p=payloadSchema.parse(JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8")));if(p.storeId!==actor.storeId||p.staffId!==actor.staffId||p.sessionVersion!==actor.sessionVersion||p.expires<Date.now()||p.expires>Date.now()+600000)throw Error();return p;
 }catch{throw new ScheduleError("CSVの確認が期限切れ、または内容が変わっています。再度プレビューしてください。");}
}
