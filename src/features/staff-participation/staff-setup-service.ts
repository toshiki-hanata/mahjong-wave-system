import "server-only";
import { randomUUID,randomBytes,createHash } from "node:crypto";
import { hash } from "bcryptjs";
import type { Prisma,PrismaClient } from "@prisma/client";
import { lockBusinessStore } from "@/features/business-days/business-day-service";
import { recordAuditLog } from "@/lib/audit-log";
import { receptionNameKey } from "@/features/visits/reception-schemas";
import { nextReceptionCode } from "@/features/visits/reception-service";
import { createParticipantSchema,linkStaffCustomerSchema,deactivateParticipantSchema,StaffSetupError,staffModesEnabled } from "./staff-mode-policy";
export { StaffSetupError,staffModesEnabled } from "./staff-mode-policy";
type Actor={storeId:string;staffId:string;sessionVersion:number};
type Database=Pick<PrismaClient,"$transaction">;
async function authorize(tx:Prisma.TransactionClient,actor:Actor,ownerOnly=false){
 const row=await tx.staff.findFirst({where:{id:actor.staffId,storeId:actor.storeId,sessionVersion:actor.sessionVersion,isActive:true,loginEnabled:true,role:{in:ownerOnly?["OWNER"]:["OWNER","MANAGER"]},store:{isActive:true}},select:{id:true,role:true}});
 if(!row)throw new StaffSetupError("スタッフの登録・連携を行う権限を確認してください。");return row;
}
async function mutate(db:Database,actor:Actor,operation:string,input:{requestKey:string},ownerOnly:boolean,work:(tx:Prisma.TransactionClient)=>Promise<string>){
 if(!staffModesEnabled())throw new StaffSetupError("スタッフ設定は準備中です。");
 const inputHash=createHash("sha256").update(JSON.stringify(input)).digest("hex");
 return db.$transaction(async tx=>{
 await lockBusinessStore(tx,actor.storeId);await authorize(tx,actor,ownerOnly);
 const prior=await tx.staffSetupRequest.findUnique({where:{storeId_requestKey:{storeId:actor.storeId,requestKey:input.requestKey}}});
 if(prior){if(prior.actorStaffId!==actor.staffId||prior.operation!==operation||prior.inputHash!==inputHash)throw new StaffSetupError("この送信キーは別の内容で処理済みです。画面を更新してください。");return{id:prior.entityId,replayed:true};}
 const id=await work(tx);await tx.staffSetupRequest.create({data:{storeId:actor.storeId,actorStaffId:actor.staffId,requestKey:input.requestKey,operation,inputHash,entityId:id}});
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_SETUP_"+operation,entityType:"Staff",entityId:id,metadata:{requestKey:input.requestKey}},tx);return{id,replayed:false};
 },{maxWait:10000,timeout:30000});
}
export async function createParticipationStaff(db:Database,raw:unknown,actor:Actor){
 const input=createParticipantSchema.parse(raw);
 // These generated authentication values are never displayed or returned. Login remains disabled.
 const id=randomUUID(),passwordHash=await hash(randomBytes(32).toString("base64url"),12);
 return mutate(db,actor,"CREATE_PARTICIPANT",input,true,async tx=>{
 const rows=await tx.staff.findMany({where:{storeId:actor.storeId},select:{id:true,name:true},take:501});if(rows.length>=500)throw new StaffSetupError("スタッフは500人までです。");
 if(rows.some(r=>receptionNameKey(r.name)===receptionNameKey(input.name))&&!input.differentPersonConfirmed)throw new StaffSetupError("同じ名前の登録があります。登録済みか、別の人かを確認してください。");
 const result=await tx.$queryRawUnsafe<Array<{id:string}>>('SELECT public.app_create_participant_staff($1::text,$2::text,$3::text,$4::text,$5::text,$6::integer) AS id',id,actor.storeId,input.name,passwordHash,actor.staffId,actor.sessionVersion);
 if(result.length!==1||result[0].id!==id)throw new StaffSetupError();
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_PARTICIPANT_REGISTER",entityType:"Staff",entityId:id,metadata:{role:"STAFF",loginEnabled:false,reason:input.reason,differentPersonConfirmed:input.differentPersonConfirmed}},tx);return id;
 });
}
async function assertLinkCanChange(tx:Prisma.TransactionClient,actor:Actor,staffId:string,customerIds:string[]){
 const profile=await tx.customer.findFirst({where:{storeId:actor.storeId,participantStaffId:staffId},select:{id:true}});
 const ids=[...new Set([...customerIds,...(profile?[profile.id]:[])])];
 if(ids.length&&await tx.visit.findFirst({where:{storeId:actor.storeId,customerId:{in:ids},status:{in:["WAITING","PLAYING"]}},select:{id:true}}))throw new StaffSetupError("勤務または私用で来店・参加中です。卓から外して退店・参加終了してから連携してください。");
}
export async function linkStaffCustomer(db:Database,raw:unknown,actor:Actor){
 const input=linkStaffCustomerSchema.parse(raw);
 return mutate(db,actor,"LINK_CUSTOMER",input,false,async tx=>{
 const person=await tx.staff.findFirst({where:{id:input.staffId,storeId:actor.storeId,isActive:true},select:{id:true,name:true}});
 if(!person)throw new StaffSetupError("同じ店舗の有効なスタッフを選択してください。");
 const old=await tx.staffCustomerLink.findUnique({where:{storeId_staffId:{storeId:actor.storeId,staffId:person.id}}});
 if((old?.revision??0)!==input.expectedRevision)throw new StaffSetupError("連携が変更されています。画面を更新してください。");
 if(input.newCustomer&&old)throw new StaffSetupError("既に私用会員が連携されています。新しい会員を重ねて作らず、既存の会員番号を確認してください。");
 let customerId:string;
 if(input.newCustomer){
 await assertLinkCanChange(tx,actor,person.id,[]);
 const customers=await tx.customer.findMany({where:{storeId:actor.storeId},select:{id:true,customerCode:true,internalName:true,participantStaffId:true},take:20001});
 if(customers.length>20000)throw new StaffSetupError("顧客の登録件数を確認してください。");
 if(customers.some(c=>!c.participantStaffId&&receptionNameKey(c.internalName)===receptionNameKey(person.name)))throw new StaffSetupError("同じ名前の会員登録があります。既存の会員番号で連携してください。");
 const c=await tx.customer.create({data:{storeId:actor.storeId,customerCode:nextReceptionCode(customers.map(c=>c.customerCode)),internalName:person.name},select:{id:true}});customerId=c.id;
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"CUSTOMER_CREATE",entityType:"Customer",entityId:c.id,metadata:{source:"staff-private-customer",staffId:person.id,reason:input.reason}},tx);
 }else{
 const c=await tx.customer.findUnique({where:{storeId_customerCode:{storeId:actor.storeId,customerCode:input.customerCode}},select:{id:true,isActive:true,participantStaffId:true}});
 if(!c||!c.isActive||c.participantStaffId)throw new StaffSetupError("同じ店舗の有効なお客さんの会員番号を確認してください。勤務用の会員情報は連携できません。");customerId=c.id;
 await assertLinkCanChange(tx,actor,person.id,[customerId,...(old?[old.customerId]:[])]);
 }
 const other=await tx.staffCustomerLink.findUnique({where:{storeId_customerId:{storeId:actor.storeId,customerId}}});
 if(other&&other.staffId!==person.id)throw new StaffSetupError("この会員は別のスタッフに連携されています。本人情報を確認してください。");
 const row=old?await tx.staffCustomerLink.update({where:{id:old.id},data:{customerId,recordedByStaffId:actor.staffId,revision:{increment:1}}}):await tx.staffCustomerLink.create({data:{storeId:actor.storeId,staffId:person.id,customerId,recordedByStaffId:actor.staffId}});
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_PRIVATE_CUSTOMER_LINK",entityType:"Staff",entityId:person.id,metadata:{beforeCustomerId:old?.customerId??null,customerId,newCustomer:input.newCustomer,revision:row.revision,reason:input.reason,personConfirmed:true}},tx);return person.id;
 });
}
export async function readStaffSetup(db:Database,actor:Actor){
 return db.$transaction(async tx=>{
 const current=await authorize(tx,actor),staff=await tx.staff.findMany({where:{storeId:actor.storeId,isActive:true},orderBy:[{name:"asc"},{id:"asc"}],take:501,select:{id:true,name:true,isActive:true,loginEnabled:true,privateCustomerLink:{select:{revision:true,customer:{select:{customerCode:true,internalName:true,isActive:true}}}}}});
 if(staff.length>500)throw new StaffSetupError("スタッフ数が表示上限を超えています。");
 return{canCreate:current.role==="OWNER",staff:staff.map(s=>({id:s.id,name:s.name,isActive:s.isActive,loginEnabled:s.loginEnabled,linkRevision:s.privateCustomerLink?.revision??0,privateCustomer:s.privateCustomerLink?.customer??null}))};
 },{maxWait:10000,timeout:30000});
}

export async function deactivateParticipationStaff(db:Database,raw:unknown,actor:Actor){
 const input=deactivateParticipantSchema.parse(raw);return mutate(db,actor,"DEACTIVATE",input,true,async tx=>{
 const person=await tx.staff.findFirst({where:{id:input.staffId,storeId:actor.storeId,isActive:true,role:"STAFF",loginEnabled:false},select:{id:true}});if(!person)throw new StaffSetupError("有効な参加専用スタッフを確認してください。ログイン用アカウントはこの操作で変更しません。");
 const profile=await tx.customer.findFirst({where:{storeId:actor.storeId,participantStaffId:person.id},select:{id:true}});
 if(profile&&await tx.visit.findFirst({where:{storeId:actor.storeId,customerId:profile.id,status:{in:["WAITING","PLAYING"]}},select:{id:true}}))throw new StaffSetupError("勤務で参加中です。卓から外し、勤務の参加を終了してから無効化してください。");
 const result=await tx.$queryRawUnsafe<Array<{id:string}>>('SELECT public.app_deactivate_participant_staff($1::text,$2::text,$3::text,$4::integer) AS id',person.id,actor.storeId,actor.staffId,actor.sessionVersion);
 if(result.length!==1||result[0].id!==person.id)throw new StaffSetupError();
 await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"STAFF_DEACTIVATE",entityType:"Staff",entityId:person.id,metadata:{source:"participation-staff-setup",reason:input.reason,privateCustomerUnchanged:true}},tx);return person.id;
 });
}