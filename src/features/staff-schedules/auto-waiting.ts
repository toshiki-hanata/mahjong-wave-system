import "server-only";
import type { Prisma,BusinessDay } from "@prisma/client";
import { checkInVisitInTransaction } from "@/features/visits/visit-service";
import { recordAuditLog } from "@/lib/audit-log";
import { linkedPersonHasOtherOpenVisit } from "@/features/staff-participation/staff-customer-availability";
import { ScheduleError } from "./policy";
/** Called only on a newly opened business day, under the store lock. Never clocks attendance. */
export async function addScheduledStaffWaiting(tx:Prisma.TransactionClient,day:BusinessDay,actor:{storeId:string;staffId:string}){
 const valid=await tx.staff.findFirst({where:{id:actor.staffId,storeId:actor.storeId,isActive:true},select:{id:true}});if(!valid)throw new ScheduleError("営業開始の担当者を確認してください。");
 const plans=await tx.staffSchedule.findMany({where:{storeId:actor.storeId,businessDate:day.label,cancelledAt:null,autoJoin:true,staff:{isActive:true}},orderBy:[{startedAt:"asc"},{id:"asc"}],take:101,select:{staffId:true,staff:{select:{name:true}}}});
 if(plans.length>100)throw new ScheduleError("当日の予定数を確認してください。");
 const seen=new Set<string>();let added=0;const skipped:string[]=[],privateVisitAlreadyOpen:string[]=[];
 for(const p of plans){if(seen.has(p.staffId))continue;seen.add(p.staffId);
 let profile=await tx.customer.findFirst({where:{storeId:actor.storeId,participantStaffId:p.staffId},select:{id:true,isActive:true}});
 if(profile&&!profile.isActive){skipped.push(p.staffId);continue;}
 if(!profile)profile=await tx.customer.create({data:{id:"staff-player-"+p.staffId,storeId:actor.storeId,participantStaffId:p.staffId,customerCode:"STAFF-"+p.staffId,internalName:p.staff.name},select:{id:true,isActive:true}});
 const visit=await tx.visit.findFirst({where:{storeId:actor.storeId,customerId:profile.id,status:{in:["WAITING","PLAYING"]}},select:{id:true}});
 if(visit)continue;
 if(await linkedPersonHasOtherOpenVisit(tx,actor.storeId,{id:profile.id,participantStaffId:p.staffId})){privateVisitAlreadyOpen.push(p.staffId);continue;}
 await checkInVisitInTransaction(tx,profile.id,actor,{allowStaffParticipant:true});added++;
 }
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_SCHEDULE_AUTO_WAITING",entityType:"BusinessDay",entityId:day.id,metadata:{scheduledStaff:seen.size,added,skippedInactiveProfiles:skipped,privateVisitAlreadyOpen,doesNotClockAttendance:true}},tx);
}
