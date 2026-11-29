import "dotenv/config";
import { randomUUID } from "node:crypto";
import { beforeAll,afterAll,describe,it,expect } from "vitest";
import { PrismaClient,type Prisma } from "@prisma/client";
import { assertConfiguredDatabaseTest } from "@/test/assert-db-test-config";
import { openBusinessDay,businessDayLabel } from "@/features/business-days/business-day-service";
import { checkOutVisit } from "@/features/visits/visit-service";
import { saveReportWorker,saveReportShift } from "@/features/daily-reports/service";
import { saveSchedule,cancelSchedule,previewScheduleRows,importScheduleRows,readSchedules } from "./service";
import { ScheduleError } from "./policy";
const enabled=process.env.RUN_STAFF_SCHEDULES_DB_TESTS==="true",db=new PrismaClient({log:[],errorFormat:"minimal"}),stores:string[]=[];
async function fixture(){
 const store=await db.store.create({data:{name:"シフト検証の架空店舗",timezone:"Asia/Tokyo"}});stores.push(store.id);const accounts=[];
 for(const role of ["OWNER","MANAGER","STAFF"] as const)accounts.push(await db.staff.create({data:{storeId:store.id,role,name:"架空"+role,loginId:randomUUID(),passwordHash:"not-login"}}));
 const [owner,manager,staff]=accounts,actor=(s:typeof owner)=>({storeId:store.id,staffId:s.id,sessionVersion:0}),date=businessDayLabel(new Date(),"Asia/Tokyo"),plan={businessDate:date,staffId:staff.id,staffName:staff.name,startedAtLocal:date+"T10:00",endedAtLocal:date+"T18:00",autoJoin:true},input={...plan,requestKey:randomUUID(),expectedRevision:0,reason:"架空の確認"};
 return{store,owner,manager,staff,actor:actor(owner),managerActor:actor(manager),staffActor:actor(staff),date,plan,input};
}
describe.skipIf(!enabled)("isolated scheduling and CSV",()=>{
 beforeAll(async()=>{await assertConfiguredDatabaseTest(db);if(process.env.QR_TEST_BRANCH_ID!=="br-sparkling-resonance-birm52b9"||process.env.STAFF_SCHEDULES_ENABLED!=="true")throw Error("Isolated schedule test required");},30000);
 afterAll(async()=>{if(stores.length){await db.staff.updateMany({where:{storeId:{in:stores}},data:{isActive:false,sessionVersion:{increment:1}}});await db.store.updateMany({where:{id:{in:stores}},data:{isActive:false}});}await db.$disconnect();},30000);
 it("allows manager plans, rejects staff/foreign IDs/stale actors, and returns no payroll fields",async()=>{
 const f=await fixture(),other=await fixture();await saveSchedule(db,f.input,f.managerActor);await expect(saveSchedule(db,{...f.input,requestKey:randomUUID()},f.staffActor)).rejects.toBeInstanceOf(ScheduleError);
 await expect(saveSchedule(db,{...f.input,staffId:other.staff.id,staffName:"",requestKey:randomUUID()},f.actor)).rejects.toBeInstanceOf(ScheduleError);
 await expect(saveSchedule(db,{...f.input,requestKey:randomUUID()},{...f.actor,sessionVersion:9})).rejects.toBeInstanceOf(ScheduleError);
 const dto=await readSchedules(db,f.managerActor,f.date.slice(0,7));expect(dto.plans).toHaveLength(1);expect(JSON.stringify(dto)).not.toMatch(/hourlyRate|passwordHash|ruleSnapshot/);
 },90000);
 it("serializes duplicate imports, skips exact rows and rolls back all on an overlap",async()=>{
 const f=await fixture(),preview=await previewScheduleRows(db,[f.plan,f.plan],f.managerActor);expect(preview.added).toBe(1);expect(preview.skipped).toBe(1);const results=await Promise.all([importScheduleRows(db,preview.token,f.managerActor),importScheduleRows(db,preview.token,f.managerActor)]);expect(results.filter(r=>r.replayed)).toHaveLength(1);expect(await db.staffSchedule.count({where:{storeId:f.store.id}})).toBe(1);
 const duplicate=await previewScheduleRows(db,[f.plan],f.actor);expect(duplicate.skipped).toBe(1);
 const invalid=await previewScheduleRows(db,[{...f.plan,startedAtLocal:f.date+"T17:00",endedAtLocal:f.date+"T20:00"}],f.actor);expect(invalid.errors).not.toEqual([]);
 const another={...f.plan,staffId:f.manager.id,staffName:"",autoJoin:false},fresh=await previewScheduleRows(db,[another],f.actor);await saveSchedule(db,{...f.input,...another,requestKey:randomUUID()},f.actor);const n=await db.staffSchedule.count({where:{storeId:f.store.id}});await importScheduleRows(db,fresh.token,f.actor);expect(await db.staffSchedule.count({where:{storeId:f.store.id}})).toBe(n);
 },90000);
 it("rechecks changed schedules after preview and never partially imports",async()=>{
 const f=await fixture(),second={...f.plan,staffId:f.manager.id,staffName:""},p=await previewScheduleRows(db,[f.plan,second],f.actor);await saveSchedule(db,{...f.input,startedAtLocal:f.date+"T17:00",endedAtLocal:f.date+"T20:00"},f.actor);
 await expect(importScheduleRows(db,p.token,f.actor)).rejects.toBeInstanceOf(ScheduleError);expect(await db.staffSchedule.count({where:{storeId:f.store.id}})).toBe(1);expect(await db.staffScheduleRequest.count({where:{storeId:f.store.id,operation:"CSV_IMPORT"}})).toBe(0);
 },90000);
 it("optimistically updates/cancels plans and rejects nonce changes",async()=>{
 const f=await fixture(),saved=await saveSchedule(db,f.input,f.actor),id=saved.ids[0];expect((await saveSchedule(db,f.input,f.actor)).replayed).toBe(true);await expect(saveSchedule(db,{...f.input,autoJoin:false},f.actor)).rejects.toBeInstanceOf(ScheduleError);
 await saveSchedule(db,{...f.input,id,expectedRevision:1,autoJoin:false,requestKey:randomUUID()},f.actor);await expect(cancelSchedule(db,{id,expectedRevision:1,requestKey:randomUUID(),reason:"取消"},f.actor)).rejects.toBeInstanceOf(ScheduleError);await cancelSchedule(db,{id,expectedRevision:2,requestKey:randomUUID(),reason:"架空の取消"},f.actor);expect((await db.staffSchedule.findUniqueOrThrow({where:{id}})).cancelledAt).not.toBeNull();
 },90000);
 it("rejects editing a plan onto another existing exact time block",async()=>{
 const f=await fixture(),first=await saveSchedule(db,f.input,f.actor);await saveSchedule(db,{...f.input,startedAtLocal:f.date+"T19:00",endedAtLocal:f.date+"T21:00",requestKey:randomUUID()},f.actor);
 await expect(saveSchedule(db,{...f.input,id:first.ids[0],expectedRevision:1,startedAtLocal:f.date+"T19:00",endedAtLocal:f.date+"T21:00",requestKey:randomUUID()},f.actor)).rejects.toBeInstanceOf(ScheduleError);
 expect((await db.staffSchedule.findUniqueOrThrow({where:{id:first.ids[0]}})).revision).toBe(1);
 },90000);
 it("queues only scheduled active staff on new open, without wages/points or replay rejoining",async()=>{
 const f=await fixture();await saveSchedule(db,f.input,f.actor);await saveSchedule(db,{...f.input,staffId:f.manager.id,staffName:"",autoJoin:false,requestKey:randomUUID()},f.actor);
 await saveSchedule(db,{...f.input,startedAtLocal:f.date+"T19:00",endedAtLocal:f.date+"T21:00",requestKey:randomUUID()},f.actor);
const unavailable=await db.staff.create({data:{storeId:f.store.id,role:"STAFF",name:"架空の退職者",loginId:randomUUID(),passwordHash:"not-login"}});
await saveSchedule(db,{...f.input,staffId:unavailable.id,staffName:"",requestKey:randomUUID()},f.actor);await db.staff.update({where:{id:unavailable.id},data:{isActive:false}});
const opened=await openBusinessDay(db,randomUUID(),f.actor);expect(opened.replayed).toBe(false);const visits=await db.visit.findMany({where:{storeId:f.store.id},include:{customer:true}});expect(visits).toHaveLength(1);expect(visits[0].status).toBe("WAITING");expect(visits[0].customer.participantStaffId).toBe(f.staff.id);expect(await db.dailyReportShift.count({where:{storeId:f.store.id}})).toBe(0);
 await checkOutVisit(db,visits[0].id,f.actor);await openBusinessDay(db,randomUUID(),f.actor);expect(await db.visit.count({where:{storeId:f.store.id,status:"WAITING"}})).toBe(0);expect(await db.pointLedgerEntry.count({where:{storeId:f.store.id}})).toBe(0);
 expect(await db.auditLog.count({where:{storeId:f.store.id,action:"STAFF_SCHEDULE_AUTO_WAITING"}})).toBe(1);
 },90000);
 it("requires explicit OWNER confirmation for importing actual attendance once",async()=>{
 const f=await fixture(),date=new Date(Date.now()-3600000),start=businessDayLabel(date,"Asia/Tokyo")+"T00:00",saved=await saveSchedule(db,f.input,f.actor),id=saved.ids[0],opened=await openBusinessDay(db,randomUUID(),f.actor),worker=await saveReportWorker(db,{requestKey:randomUUID(),name:"架空給与従業員",hourlyRateYen:1200,roundingMode:"EXACT",nightRateBps:2500,overtimeRateBps:2500,holidayRateBps:3500,overtimeAfterMinutes:480,isActive:true,reason:"架空の確認"},f.actor);
 const input={requestKey:randomUUID(),businessDayId:opened.day.id,workerId:worker.id,startedAtLocal:start,endedAtLocal:"",breaks:[],statutoryHoliday:false,reason:"実時刻と本人を確認",sourceSchedule:{id,expectedRevision:1,confirmed:true}};
 await expect(saveReportShift(db,input,f.managerActor)).rejects.toThrow();await expect(saveReportShift(db,{...input,sourceSchedule:{...input.sourceSchedule,confirmed:false}},f.actor)).rejects.toThrow();
 const actual=await saveReportShift(db,input,f.actor);expect((await db.staffSchedule.findUniqueOrThrow({where:{id}})).importedShiftId).toBe(actual.id);await expect(saveReportShift(db,{...input,requestKey:randomUUID()},f.actor)).rejects.toThrow();expect(await db.dailyReportShift.count({where:{storeId:f.store.id}})).toBe(1);
 },90000);
 it("rolls back schedule records if the audit fails",async()=>{
 const f=await fixture(),failure=new Error("synthetic audit failure"),bad={$transaction:(work:Parameters<typeof db.$transaction>[0])=>db.$transaction(async tx=>{const proxy=new Proxy(tx,{get(t,k){if(k==="auditLog")return{create:async()=>{throw failure;}};return Reflect.get(t,k);}});return (work as (client:Prisma.TransactionClient)=>Promise<unknown>)(proxy);})} as unknown as Pick<PrismaClient,"$transaction">;
 await expect(saveSchedule(bad,f.input,f.actor)).rejects.toBe(failure);expect(await db.staffSchedule.count({where:{storeId:f.store.id}})).toBe(0);expect(await db.staffScheduleRequest.count({where:{storeId:f.store.id}})).toBe(0);
 },90000);
});
