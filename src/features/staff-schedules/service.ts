import "server-only";
import { createHash,randomUUID } from "node:crypto";
import { Prisma,type PrismaClient } from "@prisma/client";
import { lockBusinessStore } from "@/features/business-days/business-day-service";
import { businessLocalDateTime } from "@/features/business-days/business-day-time";
import { recordAuditLog } from "@/lib/audit-log";
import { planRow,planTimes,savePlanInput,cancelPlanInput,ScheduleError,type PlanRow } from "./policy";
import { readPreview,signPreview,type ScheduleActor } from "./preview-token";
export const schedulesEnabled=()=>process.env.STAFF_SCHEDULES_ENABLED==="true";
type Database=Pick<PrismaClient,"$transaction">;
export async function authorizeSchedule(tx:Prisma.TransactionClient,actor:ScheduleActor){
 const staff=await tx.staff.findFirst({where:{storeId:actor.storeId,id:actor.staffId,sessionVersion:actor.sessionVersion,isActive:true,role:{in:["OWNER","MANAGER"]},store:{isActive:true}},select:{id:true,role:true,store:{select:{timezone:true}}}});
 if(!staff)throw new ScheduleError("シフトを編集する権限を確認してください。");return staff;
}
async function checkedRows(tx:Prisma.TransactionClient,actor:ScheduleActor,rows:PlanRow[],timezone:string,excludeId?:string){
 const ids=[...new Set(rows.map(r=>r.staffId))],staff=await tx.staff.findMany({where:{storeId:actor.storeId,id:{in:ids},isActive:true},select:{id:true,name:true}}),errors:string[]=[],times:ReturnType<typeof planTimes>[]=[],accepted:number[]=[],skipped:number[]=[];
 for(let i=0;i<rows.length;i++){const s=staff.find(s=>s.id===rows[i].staffId);if(!s||rows[i].staffName&&rows[i].staffName!==s.name&&rows[i].staffName!=="'"+s.name)errors.push((i+1)+"件目：同じ店舗の有効なスタッフIDと氏名を確認してください。");
 try{times[i]=planTimes(rows[i],timezone);}catch(e){errors.push((i+1)+"件目："+(e as ScheduleError).message);}}
 if(errors.length)return{errors,accepted,skipped,times,staff};
 const starts=times.map(t=>t.startedAt.getTime()),ends=times.map(t=>t.endedAt.getTime()),existing=await tx.staffSchedule.findMany({where:{storeId:actor.storeId,staffId:{in:ids},cancelledAt:null,startedAt:{lt:new Date(Math.max(...ends))},endedAt:{gt:new Date(Math.min(...starts))},...(excludeId?{id:{not:excludeId}}:{})},take:2001,select:{id:true,staffId:true,businessDate:true,startedAt:true,endedAt:true,autoJoin:true}});
 if(existing.length>2000)throw new ScheduleError("対象期間の予定が多すぎます。CSVを期間ごとに分けてください。");
 for(let i=0;i<rows.length;i++){
 const r=rows[i],t=times[i],same=(s:{staffId:string;businessDate:string;startedAt:Date;endedAt:Date;autoJoin:boolean})=>s.staffId===r.staffId&&s.businessDate===r.businessDate&&+s.startedAt===+t.startedAt&&+s.endedAt===+t.endedAt&&s.autoJoin===r.autoJoin;
 const prior=accepted.find(j=>rows[j].staffId===r.staffId&&times[j].startedAt<t.endedAt&&times[j].endedAt>t.startedAt),overlap=existing.filter(s=>s.staffId===r.staffId&&s.startedAt<t.endedAt&&s.endedAt>t.startedAt);
 if(overlap.length===1&&same(overlap[0])||prior!==undefined&&same({...rows[prior],...times[prior]})){skipped.push(i);continue;}
 if(overlap.length||prior!==undefined)errors.push((i+1)+"件目：同じスタッフの勤務予定が重複しています。");else accepted.push(i);
 }
 return{errors,accepted,skipped,times,staff};
}
async function mutate(db:Database,actor:ScheduleActor,operation:string,input:unknown,requestKey:string,work:(tx:Prisma.TransactionClient,timezone:string)=>Promise<string[]>){
 const inputHash=createHash("sha256").update(JSON.stringify(input)).digest("hex");
 return db.$transaction(async tx=>{await lockBusinessStore(tx,actor.storeId);const current=await authorizeSchedule(tx,actor),old=await tx.staffScheduleRequest.findUnique({where:{storeId_requestKey:{storeId:actor.storeId,requestKey}}});
 if(old){if(old.staffId!==actor.staffId||old.operation!==operation||old.inputHash!==inputHash)throw new ScheduleError("送信キーと操作内容が一致しません。");return{ids:old.entityIds as string[],replayed:true};}
 const ids=await work(tx,current.store.timezone);await tx.staffScheduleRequest.create({data:{storeId:actor.storeId,staffId:actor.staffId,requestKey,operation,inputHash,entityIds:ids}});
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_SCHEDULE_"+operation,entityType:"StaffSchedule",entityId:ids.length===1?ids[0]:undefined,metadata:{requestKey,ids,count:ids.length}},tx);return{ids,replayed:false};
 },{maxWait:10000,timeout:30000});
}
export async function saveSchedule(db:Database,raw:unknown,actor:ScheduleActor){
 const p=savePlanInput.parse(raw);return mutate(db,actor,"SAVE",p,p.requestKey,async(tx,timezone)=>{
 if(!p.id&&p.expectedRevision!==0)throw new ScheduleError("新しい予定の版を確認してください。");
 const old=p.id?await tx.staffSchedule.findFirst({where:{storeId:actor.storeId,id:p.id}}):null;
 if(p.id&&(!old||old.cancelledAt||old.revision!==p.expectedRevision))throw new ScheduleError("予定が変更されています。画面を更新してください。");
 if(old?.importedShiftId)throw new ScheduleError("出退勤へ読込済みの予定は変更できません。勤務実績は日報から訂正してください。");
 const checked=await checkedRows(tx,actor,[{staffId:p.staffId,staffName:p.staffName,businessDate:p.businessDate,startedAtLocal:p.startedAtLocal,endedAtLocal:p.endedAtLocal,autoJoin:p.autoJoin}],timezone,p.id);if(checked.errors.length)throw new ScheduleError(checked.errors.join("\n"));if(checked.skipped.length)throw new ScheduleError("同じ予定が登録済みです。");
 if(await tx.staffSchedule.count({where:{storeId:actor.storeId,businessDate:p.businessDate,cancelledAt:null,...(old?{id:{not:old.id}}:{})}})>=100)throw new ScheduleError("1営業日の予定は100件までです。");
 const data={staffId:p.staffId,businessDate:p.businessDate,...checked.times[0],autoJoin:p.autoJoin},row=old?await tx.staffSchedule.update({where:{id:old.id},data:{...data,revision:{increment:1}}}):await tx.staffSchedule.create({data:{storeId:actor.storeId,...data}});
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_SCHEDULE_CHANGE",entityType:"StaffSchedule",entityId:row.id,metadata:{reason:p.reason,before:old?{staffId:old.staffId,date:old.businessDate,start:old.startedAt.toISOString(),end:old.endedAt.toISOString(),autoJoin:old.autoJoin}:null,after:{staffId:row.staffId,date:row.businessDate,start:row.startedAt.toISOString(),end:row.endedAt.toISOString(),autoJoin:row.autoJoin}}},tx);return[row.id];
 });
}
export async function cancelSchedule(db:Database,raw:unknown,actor:ScheduleActor){
 const p=cancelPlanInput.parse(raw);return mutate(db,actor,"CANCEL",p,p.requestKey,async tx=>{
 const row=await tx.staffSchedule.findFirst({where:{storeId:actor.storeId,id:p.id}});if(!row||row.cancelledAt||row.revision!==p.expectedRevision)throw new ScheduleError("予定が変更されています。画面を更新してください。");
 await tx.staffSchedule.update({where:{id:row.id},data:{cancelledAt:new Date(),revision:{increment:1}}});await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_SCHEDULE_CANCEL_REASON",entityType:"StaffSchedule",entityId:row.id,metadata:{reason:p.reason}},tx);return[row.id];
 });
}
export async function previewScheduleRows(db:Database,raw:PlanRow[],actor:ScheduleActor){
 const rows=planRow.array().min(1).max(500).parse(raw);
 return db.$transaction(async tx=>{const a=await authorizeSchedule(tx,actor),c=await checkedRows(tx,actor,rows,a.store.timezone);return{errors:c.errors,skipped:c.skipped.length,added:c.accepted.length,token:c.errors.length?"":signPreview(rows,actor),rows:rows.map((r,i)=>({...r,staffName:c.staff.find(s=>s.id===r.staffId)?.name??r.staffName,duplicate:c.skipped.includes(i)}))};},{timeout:15000});
}
export async function importScheduleRows(db:Database,token:string,actor:ScheduleActor){
 const p=readPreview(token,actor);return mutate(db,actor,"CSV_IMPORT",p.rows,p.requestKey,async(tx,timezone)=>{
 const c=await checkedRows(tx,actor,p.rows,timezone);if(c.errors.length)throw new ScheduleError(c.errors.join("\n"));
 const counts=await tx.staffSchedule.groupBy({by:["businessDate"],where:{storeId:actor.storeId,businessDate:{in:[...new Set(p.rows.map(r=>r.businessDate))]},cancelledAt:null},_count:{_all:true}});
 for(const date of new Set(p.rows.map(r=>r.businessDate)))if((counts.find(x=>x.businessDate===date)?._count._all??0)+c.accepted.filter(i=>p.rows[i].businessDate===date).length>100)throw new ScheduleError("1営業日の予定は100件までです。");
 const data=c.accepted.map(i=>({id:randomUUID(),storeId:actor.storeId,staffId:p.rows[i].staffId,businessDate:p.rows[i].businessDate,...c.times[i],autoJoin:p.rows[i].autoJoin}));if(data.length)await tx.staffSchedule.createMany({data});return data.map(r=>r.id);
 });
}
export async function readSchedules(db:Database,actor:ScheduleActor,month:string){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||month<"2020-01"||month>"2100-12")throw new ScheduleError("表示月を確認してください。");
 const next=new Date(month+"-01T00:00:00Z");next.setUTCMonth(next.getUTCMonth()+1);
 return db.$transaction(async tx=>{const a=await authorizeSchedule(tx,actor),staff=await tx.staff.findMany({where:{storeId:actor.storeId,isActive:true},orderBy:[{name:"asc"},{id:"asc"}],take:501,select:{id:true,name:true}});
 if(staff.length>500)throw new ScheduleError("スタッフ数が表示上限を超えています。");
 const plans=await tx.staffSchedule.findMany({where:{storeId:actor.storeId,businessDate:{gte:month+"-01",lt:next.toISOString().slice(0,10)}},orderBy:[{businessDate:"asc"},{startedAt:"asc"},{id:"asc"}],take:3101,select:{id:true,staffId:true,businessDate:true,startedAt:true,endedAt:true,autoJoin:true,cancelledAt:true,revision:true,importedShiftId:true,staff:{select:{name:true,isActive:true}}}});
 if(plans.length>3100)throw new ScheduleError("表示上限を超えています。");return{staff,plans:plans.map(p=>({...p,startedAtLocal:businessLocalDateTime(p.startedAt,a.store.timezone).slice(0,16),endedAtLocal:businessLocalDateTime(p.endedAt,a.store.timezone).slice(0,16)}))};
 },{timeout:15000});
}
