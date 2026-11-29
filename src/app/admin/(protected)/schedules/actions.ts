"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/current-staff";
import { requireStaffActionPermit } from "@/lib/auth/staff-action-permit";
import { prisma } from "@/lib/prisma";
import { logSecurityEvent } from "@/lib/security/security-log";
import { saveSchedule,cancelSchedule,previewScheduleRows,importScheduleRows,schedulesEnabled } from "@/features/staff-schedules/service";
import { parseScheduleCsv,ScheduleError,type PlanRow } from "@/features/staff-schedules/policy";
export type ScheduleState={message?:string;errors?:string[];preview?:{stamp:string;token:string;rows:(PlanRow&{duplicate:boolean})[];added:number;skipped:number}};
function fail(error:unknown):ScheduleState{if(error instanceof ScheduleError)return{message:error.message};logSecurityEvent("REQUEST_ERROR","error");return{message:"保存できませんでした。入力と最新の予定を確認してください。"};}
export async function saveScheduleAction(_state:ScheduleState,f:FormData):Promise<ScheduleState>{
 const actor=await requireRole(["OWNER","MANAGER"]);if(!schedulesEnabled()||!prisma)return{message:"シフトは準備中です。"};await requireStaffActionPermit(actor);
 let month:string;try{const date=String(f.get("businessDate")??"");await saveSchedule(prisma,{id:String(f.get("id")??"")||undefined,expectedRevision:Number(f.get("revision")),staffId:f.get("staffId"),staffName:"",businessDate:date,startedAtLocal:f.get("startedAtLocal"),endedAtLocal:f.get("endedAtLocal"),autoJoin:f.get("autoJoin")==="on",requestKey:f.get("requestKey"),reason:f.get("reason")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});month=date.slice(0,7);}catch(e){return fail(e);}
 revalidatePath("/admin/schedules");redirect("/admin/schedules?month="+encodeURIComponent(month)+"&notice=saved&changed="+randomUUID());
}
export async function cancelScheduleAction(_state:ScheduleState,f:FormData):Promise<ScheduleState>{
 const actor=await requireRole(["OWNER","MANAGER"]);if(!schedulesEnabled()||!prisma)return{message:"シフトは準備中です。"};await requireStaffActionPermit(actor);
 try{await cancelSchedule(prisma,{id:f.get("id"),expectedRevision:Number(f.get("revision")),requestKey:f.get("requestKey"),reason:f.get("reason")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return fail(e);}
 revalidatePath("/admin/schedules");redirect("/admin/schedules?notice=cancelled&changed="+randomUUID());
}
export async function previewScheduleCsvAction(_state:ScheduleState,f:FormData):Promise<ScheduleState>{
 const actor=await requireRole(["OWNER","MANAGER"]);if(!schedulesEnabled()||!prisma)return{message:"シフトは準備中です。"};await requireStaffActionPermit(actor);
 try{const file=f.get("csv");if(!(file instanceof File)||file.size<1||file.size>262144)return{message:"256KB以下のCSVを選んでください。"};
 const bytes=await file.arrayBuffer();let text:string;try{text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}catch{text=new TextDecoder("shift_jis",{fatal:true}).decode(bytes);}
 const parsed=parseScheduleCsv(text);if(parsed.errors.length)return{errors:parsed.errors};const result=await previewScheduleRows(prisma,parsed.rows,{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});
 if(result.errors.length)return{errors:result.errors};const stamp=String(f.get("stamp")??"");if(!/^[a-f0-9-]{36}$/.test(stamp))return{message:"ファイルを選び直してください。"};return{preview:{...result,stamp}};
 }catch(e){return fail(e);}
}
export async function importScheduleCsvAction(_state:ScheduleState,f:FormData):Promise<ScheduleState>{
 const actor=await requireRole(["OWNER","MANAGER"]);if(!schedulesEnabled()||!prisma)return{message:"シフトは準備中です。"};await requireStaffActionPermit(actor);
 if(f.get("confirmed")!=="on")return{message:"プレビューを確認してチェックを付けてください。"};
 try{const token=f.get("token");if(typeof token!=="string"||token.length>750000)throw new ScheduleError();await importScheduleRows(prisma,token,{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return fail(e);}
 revalidatePath("/admin/schedules");redirect("/admin/schedules?notice=imported&changed="+randomUUID());
}
