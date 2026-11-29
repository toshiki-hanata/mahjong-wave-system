import "server-only";
import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { lockBusinessStore } from "@/features/business-days/business-day-service";
import { parseBusinessLocalDateTime } from "@/features/business-days/business-day-time";
import { recordAuditLog } from "@/lib/audit-log";
import { CASH_KINDS, workerInputSchema, shiftInputSchema, cashInputSchema, voidCashSchema, voidShiftSchema, reportId, payRuleSchema, reportNoteSchema, ReportError, ReportPermissionError } from "./policy";
import { validateWorkPeriod } from "./payroll";
export type ReportActor = { storeId: string; staffId: string; sessionVersion: number };
export async function authorizeReportOwner(tx: Prisma.TransactionClient, actor: ReportActor) {
  const owner = await tx.staff.findFirst({ where: { id: actor.staffId, storeId: actor.storeId, role: "OWNER", sessionVersion: actor.sessionVersion, isActive: true, store: { isActive: true } }, select: { id: true, store: { select: { name: true, timezone: true } } } });
  if (!owner) throw new ReportPermissionError(); return owner;
}
export async function requireReportDay(tx: Prisma.TransactionClient, actor: ReportActor, id: string) {
  const day = await tx.businessDay.findFirst({ where: { id: reportId(id), storeId: actor.storeId } }); if (!day) throw new ReportError("指定された営業日を確認できません。"); return day;
}
export function contextDate(value: string, timezone: string, day: { openedAt: Date }, allowFuture = false) {
  const date = parseBusinessLocalDateTime(value, timezone);
  if (Math.abs(date.getTime() - day.openedAt.getTime()) > 72*3600000 || (!allowFuture && date.getTime() > Date.now()+60000)) throw new ReportError("日時は営業開始の前後72時間以内で、未来にならないよう確認してください。"); return date;
}
export async function mutate(db: Pick<PrismaClient,"$transaction">, actor: ReportActor, operation: string, input: unknown, requestKey: string, work: (tx: Prisma.TransactionClient) => Promise<{ id: string; before?: Prisma.InputJsonValue|null; after?: Prisma.InputJsonValue|null }>) {
  const inputHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return db.$transaction(async tx => {
    await lockBusinessStore(tx, actor.storeId); await authorizeReportOwner(tx, actor);
    const replay = await tx.dailyReportRequest.findUnique({ where: { storeId_requestKey: { storeId: actor.storeId, requestKey } } });
    if (replay) { if (replay.staffId !== actor.staffId || replay.operation !== operation || replay.inputHash !== inputHash) throw new ReportError("送信キーと記録内容が一致しません。画面を更新してください。"); return { id: replay.entityId, replayed: true }; }
    const result = await work(tx);
    await tx.dailyReportRequest.create({ data: { storeId: actor.storeId, staffId: actor.staffId, requestKey, operation, inputHash, entityId: result.id } });
    await recordAuditLog({ storeId: actor.storeId, actorStaffId: actor.staffId, action: "DAILY_REPORT_"+operation, entityType: "DailyReport", entityId: result.id, metadata: { before: result.before ?? null, after: result.after ?? null, requestKey } }, tx);
    return { id: result.id, replayed: false };
  }, { maxWait:10000, timeout:30000 });
}
export async function saveReportWorker(db: Pick<PrismaClient,"$transaction">, raw: unknown, actor: ReportActor) {
  const input = workerInputSchema.parse(raw);
  return mutate(db, actor, "WORKER_SAVE", input, input.requestKey, async tx => {
    const { id, expectedRevision } = input; const data = { name:input.name, ...payRuleSchema.parse(input), isActive:input.isActive };
    if(data.isActive && await tx.dailyReportWorker.count({where:{storeId:actor.storeId,name:data.name,isActive:true,...(id?{id:{not:id}}:{})}})) throw new ReportError("同じ名前の有効な従業員がいます。区別できる名前を入力してください。");
    if (id) {
      const old = await tx.dailyReportWorker.findFirst({ where: { id, storeId: actor.storeId } }); if (!old || old.revision !== expectedRevision) throw new ReportError("従業員設定が変更されています。画面を更新してください。");
      await tx.dailyReportWorker.update({ where: { id }, data: { ...data, revision: { increment:1 } } });
      return { id, before: { name: old.name, ...payRuleSchema.parse(old), isActive: old.isActive }, after: { ...data, reason: input.reason } };
    }
    if (await tx.dailyReportWorker.count({ where:{storeId:actor.storeId} }) >= 500) throw new ReportError("従業員の登録上限です。");
    const same = await tx.dailyReportWorker.count({ where:{storeId:actor.storeId,name:input.name,isActive:true} }); if (same) throw new ReportError("同じ名前の有効な従業員がいます。区別できる名前を入力してください。");
    const row = await tx.dailyReportWorker.create({ data:{storeId:actor.storeId,...data} }); return { id:row.id, after:{...data,reason:input.reason} };
  });
}
export async function saveReportShift(db: Pick<PrismaClient,"$transaction">, raw: unknown, actor: ReportActor) {
  const input = shiftInputSchema.parse(raw);
  return mutate(db, actor, "SHIFT_SAVE", input, input.requestKey, async tx => {
    const day = await requireReportDay(tx,actor,input.businessDayId), worker = await tx.dailyReportWorker.findFirst({where:{id:input.workerId,storeId:actor.storeId}}); if(!worker) throw new ReportError("従業員を確認してください。");
    const source = input.sourceSchedule;
    if(source && (process.env.STAFF_SCHEDULES_ENABLED!=="true" || input.id))throw new ReportError("予定からの読込は新しい勤務の記録だけに利用できます。");
    const plan=source?await tx.staffSchedule.findFirst({where:{id:source.id,storeId:actor.storeId,businessDate:day.label,cancelledAt:null,staff:{isActive:true}}}):null;
    if(source&&(!plan||plan.revision!==source.expectedRevision||plan.importedShiftId))throw new ReportError("予定が変更済み、または読込済みです。最新の予定を確認してください。");
    const old = input.id ? await tx.dailyReportShift.findFirst({where:{id:input.id,storeId:actor.storeId,businessDayId:day.id}}) : null;
    if(input.id && (!old || old.voidedAt || old.revision!==input.expectedRevision || old.workerId!==input.workerId)) throw new ReportError("勤務記録が更新されています。画面を更新してください。");
    if(!old && !worker.isActive) throw new ReportError("無効な従業員の新規勤務は記録できません。");
    const startedAt=contextDate(input.startedAtLocal,day.timezone,day), endedAt=input.endedAtLocal?contextDate(input.endedAtLocal,day.timezone,day):null;
    const breaks=input.breaks.map(b=>({start:parseBusinessLocalDateTime(b.start,day.timezone).toISOString(),end:parseBusinessLocalDateTime(b.end,day.timezone).toISOString()}));validateWorkPeriod(startedAt,endedAt,breaks);
    const overlap=await tx.dailyReportShift.findFirst({where:{storeId:actor.storeId,workerId:worker.id,voidedAt:null,...(old?{id:{not:old.id}}:{}),...(endedAt?{startedAt:{lt:endedAt}}:{}),OR:[{endedAt:null},{endedAt:{gt:startedAt}}]},select:{id:true}});if(overlap)throw new ReportError("同じ従業員の勤務時間が重複しています。未退勤の記録も確認してください。");
    if(!old && await tx.dailyReportShift.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=500)throw new ReportError("勤務記録の上限です。");
    const data={startedAt,endedAt,breaks,statutoryHoliday:input.statutoryHoliday};
    const row=old?await tx.dailyReportShift.update({where:{id:old.id},data:{...data,...(input.refreshPayRule?{ruleSnapshot:payRuleSchema.parse(worker)}:{}),revision:{increment:1}}}):await tx.dailyReportShift.create({data:{...data,storeId:actor.storeId,businessDayId:day.id,workerId:worker.id,workerName:worker.name,ruleSnapshot:payRuleSchema.parse(worker)}});
    if(plan)await tx.staffSchedule.update({where:{id:plan.id},data:{importedShiftId:row.id,revision:{increment:1}}});
    return{id:row.id,before:old?{start:old.startedAt.toISOString(),end:old.endedAt?.toISOString()??null,breaks:old.breaks,ruleSnapshot:old.ruleSnapshot}:null,after:{start:startedAt.toISOString(),end:endedAt?.toISOString()??null,breaks,statutoryHoliday:input.statutoryHoliday,ruleSnapshot:row.ruleSnapshot,sourceScheduleId:plan?.id??null,reason:input.reason}};
  });
}
async function ensureOutBalance(tx:Prisma.TransactionClient,actor:ReportActor,dayId:string,workerId:string,addition:{kind:string;amountYen:number},excludeId?:string){
  const rows=await tx.dailyReportCashEntry.groupBy({by:["kind"],where:{storeId:actor.storeId,businessDayId:dayId,workerId,voidedAt:null,...(excludeId?{id:{not:excludeId}}:{}),kind:{in:["STAFF_OUT","STAFF_RETURN"]}},_sum:{amountYen:true}});
  const out=(rows.find(r=>r.kind==="STAFF_OUT")?._sum.amountYen??0)+(addition.kind==="STAFF_OUT"?addition.amountYen:0),returned=(rows.find(r=>r.kind==="STAFF_RETURN")?._sum.amountYen??0)+(addition.kind==="STAFF_RETURN"?addition.amountYen:0);
  if(returned>out)throw new ReportError("戻し入金がこの営業日のアウト出金を超えます。元の出金と対象従業員を確認してください。");
}
export async function recordReportCash(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
  const input=cashInputSchema.parse(raw);
  return mutate(db,actor,"CASH_CREATE",input,input.requestKey,async tx=>{
    if(input.kind==="SET_SALE")throw new ReportError("セット売上はセット利用明細から記録してください。");
    const day=await requireReportDay(tx,actor,input.businessDayId), occurredAt=contextDate(input.occurredAtLocal,day.timezone,day), worker=input.workerId?await tx.dailyReportWorker.findFirst({where:{id:input.workerId,storeId:actor.storeId}}):null;
    if(CASH_KINDS[input.kind].worker&&!worker)throw new ReportError("対象の従業員を確認してください。");
    if(worker)await ensureOutBalance(tx,actor,day.id,worker.id,input);
    if(await tx.dailyReportCashEntry.count({where:{storeId:actor.storeId,businessDayId:day.id}})>=2000)throw new ReportError("入出金記録の上限です。");
    const targetCode=input.service?.customerCode??input.customerCode;
    const customer=targetCode?await tx.customer.findUnique({where:{storeId_customerCode:{storeId:actor.storeId,customerCode:targetCode}},select:{id:true,internalName:true,isActive:true,participantStaffId:true}}):null;
    if(input.service&&(!customer||!customer.isActive||customer.participantStaffId))throw new ReportError("サービス料の対象会員を確認してください。");
    if(input.customerCode&&(!customer||customer.participantStaffId||(!customer.isActive&&input.kind==="GUEST_OUT")))throw new ReportError("ゲストアウトの対象会員を確認してください。");
    if(input.customerCode&&customer)await ensureGuestBalance(tx,actor,day.id,customer.id,input);
    const guestDetails=input.customerCode&&customer?{version:1,customerName:customer.internalName,customerCode:input.customerCode}:undefined;
    const serviceDetails=input.service&&customer?{version:1,...input.service,customerName:customer.internalName}:undefined;
    const row=await tx.dailyReportCashEntry.create({data:{customerId:customer?.id,serviceDetails,guestDetails,storeId:actor.storeId,businessDayId:day.id,workerId:worker?.id,workerName:worker?.name,kind:input.kind,amountYen:input.amountYen,description:input.description,occurredAt}});return{id:row.id,after:{kind:input.kind,amountYen:input.amountYen,workerId:worker?.id??null,description:input.description,occurredAt:occurredAt.toISOString()}};
  });
}
export async function voidReportCash(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
  const input=voidCashSchema.parse(raw);return mutate(db,actor,"CASH_VOID",input,input.requestKey,async tx=>{
    await requireReportDay(tx,actor,input.businessDayId);const old=await tx.dailyReportCashEntry.findFirst({where:{id:input.entryId,storeId:actor.storeId,businessDayId:input.businessDayId}});if(!old||old.voidedAt)throw new ReportError("すでに取消済み、または対象の記録を確認できません。");
    if(await tx.dailyReportStockMove.findFirst({where:{storeId:actor.storeId,cashEntryId:old.id},select:{id:true}}))throw new ReportError("商品販売の入金は在庫明細から取り消してください。");
    if(await tx.dailyReportSetEntry.findFirst({where:{storeId:actor.storeId,cashEntryId:old.id},select:{id:true}}))throw new ReportError("セット売上はセット利用明細から取り消してください。");
    if((old.kind==="GUEST_OUT"||old.kind==="GUEST_RETURN")&&old.customerId)await ensureGuestBalance(tx,actor,input.businessDayId,old.customerId,{kind:"NONE",amountYen:0},old.id);
    if(old.workerId)await ensureOutBalance(tx,actor,input.businessDayId,old.workerId,{kind:"NONE",amountYen:0},old.id);
    await tx.dailyReportCashEntry.update({where:{id:old.id},data:{voidedAt:new Date(),voidReason:input.reason}});return{id:old.id,before:{kind:old.kind,amountYen:old.amountYen},after:{voided:true,reason:input.reason}};
  });
}

export async function voidReportShift(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=voidShiftSchema.parse(raw);return mutate(db,actor,"SHIFT_VOID",input,input.requestKey,async tx=>{await requireReportDay(tx,actor,input.businessDayId);const row=await tx.dailyReportShift.findFirst({where:{storeId:actor.storeId,businessDayId:input.businessDayId,id:input.entryId}});if(!row||row.voidedAt||row.revision!==input.expectedRevision)throw new ReportError("すでに取消済み、または対象の勤務を確認できません。");await tx.dailyReportShift.update({where:{id:row.id},data:{voidedAt:new Date(),voidReason:input.reason,revision:{increment:1}}});return{id:row.id,before:{start:row.startedAt.toISOString(),end:row.endedAt?.toISOString()??null},after:{voided:true,reason:input.reason}};});
}

export async function saveReportNote(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:ReportActor){
 const input=reportNoteSchema.parse(raw);return mutate(db,actor,"NOTE_SAVE",input,input.requestKey,async tx=>{
  await requireReportDay(tx,actor,input.businessDayId);const old=await tx.dailyReportNote.findFirst({where:{storeId:actor.storeId,businessDayId:input.businessDayId},orderBy:{revision:"desc"}});
  if((old?.revision??0)!==input.expectedRevision)throw new ReportError("番責・備考が変更されています。画面を更新してください。");if((old?.revision??0)>=100)throw new ReportError("この営業日の備考履歴が100件に達しています。");
  const responsible=await tx.staff.findFirst({where:{storeId:actor.storeId,id:input.responsibleStaffId},select:{id:true,name:true,isActive:true}});if(!responsible||(!responsible.isActive&&old?.responsibleStaffId!==responsible.id))throw new ReportError("同じ店舗の有効な番責を選んでください。");
  const recorder=await tx.staff.findFirstOrThrow({where:{storeId:actor.storeId,id:actor.staffId},select:{name:true}}),row=await tx.dailyReportNote.create({data:{storeId:actor.storeId,businessDayId:input.businessDayId,revision:(old?.revision??0)+1,responsibleStaffId:responsible.id,responsibleName:responsible.name,recordedByStaffId:actor.staffId,recordedByName:recorder.name,memo:input.memo,confirmed:input.confirmed,reason:input.reason}});
  return{id:row.id,before:old?{revision:old.revision,responsibleStaffId:old.responsibleStaffId}:null,after:{revision:row.revision,responsibleStaffId:row.responsibleStaffId,confirmed:row.confirmed,reason:input.reason}};
 });
}

async function ensureGuestBalance(tx:Prisma.TransactionClient,actor:ReportActor,dayId:string,customerId:string,addition:{kind:string;amountYen:number},excludeId?:string){
 const rows=await tx.dailyReportCashEntry.groupBy({by:["kind"],where:{storeId:actor.storeId,businessDayId:dayId,customerId,voidedAt:null,...(excludeId?{id:{not:excludeId}}:{}),kind:{in:["GUEST_OUT","GUEST_RETURN"]}},_sum:{amountYen:true}}),out=(rows.find(r=>r.kind==="GUEST_OUT")?._sum.amountYen??0)+(addition.kind==="GUEST_OUT"?addition.amountYen:0),returned=(rows.find(r=>r.kind==="GUEST_RETURN")?._sum.amountYen??0)+(addition.kind==="GUEST_RETURN"?addition.amountYen:0);
 if(returned>out)throw new ReportError("ゲストの戻し入金が同じ営業日の出金を超えます。翌営業日への繰越しは行いません。");
}
