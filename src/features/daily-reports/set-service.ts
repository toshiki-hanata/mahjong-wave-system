import "server-only";
import { type Prisma,type PrismaClient } from "@prisma/client";
import { parseBusinessLocalDateTime } from "@/features/business-days/business-day-time";
import { authorizeReportOwner,mutate,requireReportDay,type ReportActor } from "./service";
import { ReportError } from "./policy";
import { DEFAULT_SET_RATES,setRateInput,setEntryInput,voidSetInput,calculateSetCharge } from "./set-policy";
async function rates(tx:Prisma.TransactionClient,storeId:string){return await tx.dailyReportSetRate.findUnique({where:{storeId}})??{storeId,...DEFAULT_SET_RATES};}
export async function reportSetRates(db:PrismaClient,actor:ReportActor){return db.$transaction(async tx=>{await authorizeReportOwner(tx,actor);return rates(tx,actor.storeId);});}
export async function saveReportSetRates(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=setRateInput.parse(raw);return mutate(db,actor,"SET_RATE_SAVE",input,input.requestKey,async tx=>{
  const old=await rates(tx,actor.storeId);if(old.revision!==input.expectedRevision)throw new ReportError("セット単価が変更されています。画面を更新してください。");const data={generalQuarterYen:input.generalQuarterYen,studentQuarterYen:input.studentQuarterYen};
  const saved=old.revision?await tx.dailyReportSetRate.update({where:{storeId:actor.storeId},data:{...data,revision:{increment:1}}}):await tx.dailyReportSetRate.create({data:{...data,storeId:actor.storeId}});
  return{id:actor.storeId,before:{generalQuarterYen:old.generalQuarterYen,studentQuarterYen:old.studentQuarterYen,revision:old.revision},after:{...data,revision:saved.revision,reason:input.reason}};
 });
}
export async function recordReportSetEntry(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=setEntryInput.parse(raw);return mutate(db,actor,"SET_ENTRY_CREATE",input,input.requestKey,async tx=>{
  const day=await requireReportDay(tx,actor,input.businessDayId),table=await tx.mahjongTable.findFirst({where:{storeId:actor.storeId,id:input.mahjongTableId}}),tariff=await rates(tx,actor.storeId);
  if(!table||(!table.isActive&&!day.closedAt))throw new ReportError("同じ店舗の利用可能な卓を選んでください。");if(tariff.revision!==input.expectedRateRevision)throw new ReportError("セット単価が変更されています。画面を更新してください。");
  const start=parseBusinessLocalDateTime(input.startedAtLocal,day.timezone),end=parseBusinessLocalDateTime(input.endedAtLocal,day.timezone),quarterPriceYen=input.rateClass==="GENERAL"?tariff.generalQuarterYen:tariff.studentQuarterYen,charge=calculateSetCharge(start,end,quarterPriceYen);
  if(start<day.openedAt||end>new Date()||(day.closedAt&&end>day.closedAt))throw new ReportError("セット利用は対象営業の開始から終了までの、利用終了済みの日時を入力してください。");
  if(end>start){const existing=await tx.dailyReportSetEntry.findFirst({where:{storeId:actor.storeId,mahjongTableId:table.id,voidedAt:null,startedAt:{lt:end},endedAt:{gt:start}},select:{id:true}}),free=await tx.tableSession.findFirst({where:{storeId:actor.storeId,mahjongTableId:table.id,startedAt:{lt:end},OR:[{endedAt:null},{endedAt:{gt:start}}]},select:{id:true}});if(existing||free)throw new ReportError("同じ卓のフリー/セット利用時間が重複しています。卓と実際の日時を確認してください。");}
  if(await tx.dailyReportSetEntry.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=2000)throw new ReportError("この営業日のセット明細上限です。");
  if(charge.amountYen>0&&await tx.dailyReportCashEntry.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=2000)throw new ReportError("入出金明細の上限です。");
  const cash=charge.amountYen?await tx.dailyReportCashEntry.create({data:{storeId:actor.storeId,businessDayId:day.id,kind:"SET_SALE",amountYen:charge.amountYen,description:"セット："+table.name.slice(0,80)+"／"+input.representativeName,occurredAt:end}}):null;
  const row=await tx.dailyReportSetEntry.create({data:{storeId:actor.storeId,businessDayId:day.id,mahjongTableId:table.id,tableName:table.name,representativeName:input.representativeName,rateClass:input.rateClass,startedAt:start,endedAt:end,quarterPriceYen,billedQuarters:charge.billedQuarters,amountYen:charge.amountYen,headcount:input.headcount,description:input.description,cashEntryId:cash?.id}});
  return{id:row.id,after:{mahjongTableId:table.id,startedAt:start.toISOString(),endedAt:end.toISOString(),rateClass:row.rateClass,quarterPriceYen,billedQuarters:row.billedQuarters,amountYen:row.amountYen,cashEntryId:cash?.id??null,reason:input.description}};
 });
}
export async function voidReportSetEntry(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=voidSetInput.parse(raw);return mutate(db,actor,"SET_ENTRY_VOID",input,input.requestKey,async tx=>{
  await requireReportDay(tx,actor,input.businessDayId);const row=await tx.dailyReportSetEntry.findFirst({where:{storeId:actor.storeId,businessDayId:input.businessDayId,id:input.entryId,voidedAt:null}});if(!row)throw new ReportError("取消済み、またはセットの対象記録を確認できません。");const voidedAt=new Date();
  if(row.cashEntryId){const cash=await tx.dailyReportCashEntry.findFirst({where:{storeId:actor.storeId,id:row.cashEntryId,kind:"SET_SALE",voidedAt:null}});if(!cash||cash.amountYen!==row.amountYen)throw new ReportError("セット利用と売上の記録を照合してください。");await tx.dailyReportCashEntry.update({where:{id:cash.id},data:{voidedAt,voidReason:input.reason}});}
  await tx.dailyReportSetEntry.update({where:{id:row.id},data:{voidedAt,voidReason:input.reason}});return{id:row.id,before:{amountYen:row.amountYen,billedQuarters:row.billedQuarters},after:{voided:true,reason:input.reason}};
 });
}
export async function readReportSets(tx:Prisma.TransactionClient,actor:ReportActor,dayId:string){
 const[tariff,tables,entries]=await Promise.all([rates(tx,actor.storeId),tx.mahjongTable.findMany({where:{storeId:actor.storeId},select:{id:true,name:true,isActive:true},orderBy:[{sortOrder:"asc"},{name:"asc"},{id:"asc"}],take:501}),tx.dailyReportSetEntry.findMany({where:{storeId:actor.storeId,businessDayId:dayId},orderBy:[{startedAt:"asc"},{id:"asc"}],take:2001})]);
 if(tables.length>500||entries.length>2000)throw new ReportError("卓/セット明細の出力上限を超えました。");const active=entries.filter(e=>!e.voidedAt);return{tariff,tables,entries,groups:active.length,knownHeadcount:active.reduce((n,e)=>n+(e.headcount??0),0),missingHeadcountGroups:active.filter(e=>e.headcount===null).length};
}
