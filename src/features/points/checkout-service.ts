import "server-only";
import { isStaffPrivateCustomer } from "@/features/staff-participation/staff-customer-availability";
import { createHash,randomUUID } from "node:crypto";
import { Prisma,type PrismaClient } from "@prisma/client";
import { lockBusinessStore } from "@/features/business-days/business-day-service";
import { recordAuditLog } from "@/lib/audit-log";
import { readCheckoutPointState,pendingPointReviewRows } from "./checkout-state";
import { couponGoalInput,acknowledgePointReviewInput,yakumanDayInput,redeemCouponInput,pointPartsSchema,pointDifference,emptyPointParts,POINT_KEYS,MAX_POINTS } from "./checkout-policy";
export class CheckoutPointError extends Error {}
export type PointActor={storeId:string;staffId:string;sessionVersion?:number};
export function checkoutPointsEnabled(){return process.env.CHECKOUT_POINTS_ENABLED==="true";}
async function staff(tx:Prisma.TransactionClient,actor:PointActor,owner=false){
  const row=await tx.staff.findFirst({where:{id:actor.staffId,storeId:actor.storeId,isActive:true,store:{isActive:true},...(actor.sessionVersion===undefined?{}:{sessionVersion:actor.sessionVersion}),role:{in:owner?["OWNER"]:["OWNER","MANAGER","STAFF"]}},select:{id:true,role:true}});
  if(!row)throw new CheckoutPointError("この操作の権限を確認できません。");return row;
}
async function operation(db:Pick<PrismaClient,"$transaction">,actor:PointActor,name:string,input:{requestKey:string},owner:boolean,work:(tx:Prisma.TransactionClient)=>Promise<string>){
  if(!checkoutPointsEnabled())throw new CheckoutPointError("退店ポイントは準備中です。");
  const inputHash=createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return db.$transaction(async tx=>{
    await lockBusinessStore(tx,actor.storeId);await staff(tx,actor,owner);
    const prior=await tx.pointOperation.findUnique({where:{storeId_requestKey:{storeId:actor.storeId,requestKey:input.requestKey}}});
    if(prior){if(prior.actorStaffId!==actor.staffId||prior.operation!==name||prior.inputHash!==inputHash)throw new CheckoutPointError("送信内容が変わっています。画面を更新してください。");return prior.entityId;}
    const id=await work(tx);
    await tx.pointOperation.create({data:{storeId:actor.storeId,actorStaffId:actor.staffId,requestKey:input.requestKey,operation:name,inputHash,entityId:id}});
    await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"POINT_"+name,entityType:"PointOperation",entityId:id,metadata:{requestKey:input.requestKey}},tx);
    return id;
  },{maxWait:10000,timeout:30000});
}
export async function saveCouponGoal(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:PointActor){
  const input=couponGoalInput.parse(raw);return operation(db,actor,"COUPON_GOAL",input,true,async tx=>{
    const old=input.id?await tx.pointCouponGoal.findFirst({where:{storeId:actor.storeId,id:input.id}}):null;
    if(input.id&&(!old||old.revision!==input.expectedRevision))throw new CheckoutPointError("特典設定が変更されています。画面を更新してください。");
    if(!old&&await tx.pointCouponGoal.count({where:{storeId:actor.storeId}})>=1000)throw new CheckoutPointError("特典の登録上限です。");
    if(input.isActive&&await tx.pointCouponGoal.count({where:{storeId:actor.storeId,isActive:true,...(old?{id:{not:old.id}}:{})}})>=100)throw new CheckoutPointError("有効な特典は100件までです。");
    const data={threshold:input.threshold,title:input.title,description:input.description,isActive:input.isActive};
    const saved=old?await tx.pointCouponGoal.update({where:{id:old.id},data:{...data,revision:{increment:1}}}):await tx.pointCouponGoal.create({data:{storeId:actor.storeId,...data}});
    await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"POINT_COUPON_GOAL_CHANGE",entityType:"PointCouponGoal",entityId:saved.id,metadata:{before:old?{threshold:old.threshold,title:old.title,description:old.description,isActive:old.isActive}:null,after:{...data,reason:input.reason}}},tx);return saved.id;
  });
}
export async function saveYakumanDay(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:PointActor){
  const input=yakumanDayInput.parse(raw);return operation(db,actor,"YAKUMAN",input,false,async tx=>{
    const customer=await tx.customer.findFirst({where:{id:input.customerId,storeId:actor.storeId,isActive:true,participantStaffId:null}});
    const visit=await tx.visit.findFirst({where:{storeId:actor.storeId,customerId:input.customerId,businessDayId:input.businessDayId,status:{in:["WAITING","PLAYING"]},businessDay:{closedAt:null}}});
    if(!customer||!visit)throw new CheckoutPointError("営業中で来店中のお客さんを確認してください。");
    const key={storeId:actor.storeId,customerId:input.customerId,businessDayId:input.businessDayId},old=await tx.pointYakumanDay.findUnique({where:{storeId_customerId_businessDayId:key}});
    if((old?.revision??0)!==input.expectedRevision)throw new CheckoutPointError("役満の回数が変更されています。画面を更新してください。");
    const row=old?await tx.pointYakumanDay.update({where:{id:old.id},data:{count:input.count,actorStaffId:actor.staffId,revision:{increment:1}}}):await tx.pointYakumanDay.create({data:{...key,count:input.count,actorStaffId:actor.staffId}});
    if(old&&input.count<old.count)await flagCheckoutPointReview(tx,actor,[input.customerId],input.businessDayId,"YAKUMAN:"+row.id+":"+row.revision);
    await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"POINT_YAKUMAN_CONFIRM",entityType:"PointYakumanDay",entityId:row.id,metadata:{before:old?.count??0,after:input.count,reason:input.reason,customerId:input.customerId,businessDayId:input.businessDayId}},tx);return row.id;
  });
}
export async function redeemPointCoupon(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:PointActor){
  const input=redeemCouponInput.parse(raw);return operation(db,actor,"COUPON_REDEEM",input,false,async tx=>{
    const row=await tx.pointCoupon.findFirst({where:{id:input.couponId,storeId:actor.storeId,customerId:input.customerId,customer:{isActive:true}}});
    if(!row||row.redeemedAt)throw new CheckoutPointError("このクーポンは利用済み、または確認できません。");
    if(await tx.visit.findFirst({where:{storeId:actor.storeId,customerId:input.customerId,status:{in:["WAITING","PLAYING"]}},select:{id:true}}))throw new CheckoutPointError("クーポンは退店後に本人へ確認して利用してください。");
    await tx.pointCoupon.update({where:{id:row.id},data:{redeemedAt:new Date(),redeemedByStaffId:actor.staffId}});return row.id;
  });
}
/** Called only inside checkout's transaction after the store/customer locks and status update. */
export async function awardCheckoutPoints(tx:Prisma.TransactionClient,visit:{id:string;customerId:string;businessDayId:string|null;staffPrivate?:boolean},actor:PointActor){
  if(!checkoutPointsEnabled()||!visit.businessDayId||visit.staffPrivate)return null;await staff(tx,actor);
  const customer=await tx.customer.findFirst({where:{id:visit.customerId,storeId:actor.storeId,isActive:true,participantStaffId:null}});
  if(!customer)return null;
  const prior=await tx.checkoutPointReceipt.findUnique({where:{storeId_visitId:{storeId:actor.storeId,visitId:visit.id}}});if(prior)return prior;
  const day=await tx.businessDay.findFirst({where:{id:visit.businessDayId,storeId:actor.storeId}}),closedVisit=await tx.visit.findFirst({where:{id:visit.id,storeId:actor.storeId,customerId:visit.customerId,businessDayId:visit.businessDayId,status:"CHECKED_OUT"}});
  if(!day||!closedVisit)throw new CheckoutPointError("退店と営業日を確認できません。");
  const state=await readCheckoutPointState(tx,actor.storeId,visit.customerId,day),current=state.current;
  const award=pointDifference(state.target,state.already),before=current._sum.delta??0,balanceAfter=before+award.points;
  if(!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(balanceAfter)||balanceAfter>MAX_POINTS)throw new CheckoutPointError("ポイント残高を責任者に確認してください。");
  const ledger=award.points?await tx.pointLedgerEntry.create({data:{storeId:actor.storeId,customerId:visit.customerId,actorStaffId:actor.staffId,kind:"CHECKOUT",delta:award.points,balanceAfter,sequenceNumber:current._count._all+1,requestKey:randomUUID(),reason:"退店時の来店・連続来店・対局・役満ポイント"}}):null;
  const receipt=await tx.checkoutPointReceipt.create({data:{storeId:actor.storeId,customerId:visit.customerId,businessDayId:day.id,visitId:visit.id,actorStaffId:actor.staffId,ledgerEntryId:ledger?.id,earnedPoints:award.points,balanceAfter,breakdown:award.breakdown,needsReview:award.needsReview}});
  if(award.needsReview)await flagCheckoutPointReview(tx,actor,[visit.customerId],day.id,"CHECKOUT:"+receipt.id);
  let issued=0;
  if(!award.needsReview){
    const goals=await tx.pointCouponGoal.findMany({where:{storeId:actor.storeId,isActive:true,threshold:{lte:balanceAfter},coupons:{none:{storeId:actor.storeId,customerId:visit.customerId}}},take:101});
    if(goals.length>100)throw new CheckoutPointError("特典設定の上限を確認してください。");
    if(goals.length){await tx.pointCoupon.createMany({data:goals.map(g=>({id:randomUUID(),storeId:actor.storeId,customerId:visit.customerId,goalId:g.id,receiptId:receipt.id,threshold:g.threshold,title:g.title,description:g.description}))});issued=goals.length;}
  }
  await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"CHECKOUT_POINTS_AWARDED",entityType:"CheckoutPointReceipt",entityId:receipt.id,metadata:{visitId:visit.id,customerId:visit.customerId,businessDayId:day.id,points:award.points,balanceAfter,breakdown:award.breakdown,needsReview:award.needsReview,issuedCoupons:issued}},tx);
  return receipt;
}
export async function readCheckoutCustomer(tx:Prisma.TransactionClient,subject:{storeId:string;customerId:string}){
  if(!checkoutPointsEnabled())return null;
  const where={storeId:subject.storeId,customerId:subject.customerId},latest=await tx.visit.findFirst({where,orderBy:[{checkedInAt:"desc"},{id:"desc"}],select:{id:true,status:true,staffPrivate:true}});
  const pointsExcluded=Boolean(latest?.staffPrivate)||await isStaffPrivateCustomer(tx,subject.storeId,subject.customerId);
  const[receipt,coupons,balance]=await Promise.all([
    latest?.status==="CHECKED_OUT"?tx.checkoutPointReceipt.findUnique({where:{storeId_visitId:{storeId:subject.storeId,visitId:latest.id}},select:{id:true,earnedPoints:true,balanceAfter:true,breakdown:true,createdAt:true}}):null,
    tx.pointCoupon.findMany({where,orderBy:[{createdAt:"desc"},{id:"desc"}],take:100,select:{id:true,title:true,description:true,threshold:true,createdAt:true,redeemedAt:true}}),
    tx.pointLedgerEntry.aggregate({where,_sum:{delta:true}})
  ]);
  const value=balance._sum.delta??0,next=pointsExcluded?null:await tx.pointCouponGoal.findFirst({where:{storeId:subject.storeId,isActive:true,coupons:{none:where}},orderBy:[{threshold:"asc"},{id:"asc"}],select:{title:true,description:true,threshold:true}});
  return{pointsExcluded,staffPrivateCheckout:Boolean(latest?.status==="CHECKED_OUT"&&latest.staffPrivate),balance:value,activeVisit:Boolean(latest&&latest.status!=="CHECKED_OUT"),receipt:receipt?{...receipt,breakdown:pointPartsSchema.parse(receipt.breakdown)}:null,coupons,next:next?{...next,remaining:Math.max(0,next.threshold-value)}:null};
}
export async function readStaffCheckout(db:PrismaClient,actor:PointActor,customerId:string){
  return db.$transaction(async tx=>{
    const actorRow=await staff(tx,actor),customer=await tx.customer.findFirst({where:{id:customerId,storeId:actor.storeId,participantStaffId:null},select:{id:true,isActive:true}});
    if(!customer)return null;
    const visit=await tx.visit.findFirst({where:{storeId:actor.storeId,customerId,status:{in:["WAITING","PLAYING"]},businessDayId:{not:null},businessDay:{closedAt:null}},select:{businessDayId:true}});
    const yakuman=visit?.businessDayId?await tx.pointYakumanDay.findUnique({where:{storeId_customerId_businessDayId:{storeId:actor.storeId,customerId,businessDayId:visit.businessDayId}}}):null;
    const summary=await readCheckoutCustomer(tx,{storeId:actor.storeId,customerId}),reviews=await pendingPointReviewRows(tx,actor.storeId,customerId);
    return{summary,canConfigure:actorRow.role==="OWNER",isActive:customer.isActive,businessDayId:visit?.businessDayId??null,yakumanCount:yakuman?.count??0,yakumanRevision:yakuman?.revision??0,needsReview:reviews.items.length>0,pendingReviews:reviews.items,canReview:actorRow.role==="OWNER"||actorRow.role==="MANAGER"};
  },{maxWait:10000,timeout:30000});
}
export async function readCouponGoals(db:PrismaClient,actor:PointActor){
  return db.$transaction(async tx=>{await staff(tx,actor,true);return tx.pointCouponGoal.findMany({where:{storeId:actor.storeId},orderBy:[{isActive:"desc"},{threshold:"asc"},{id:"asc"}],take:1000});});
}
export async function flagCheckoutPointReview(tx:Prisma.TransactionClient,actor:PointActor,customerIds:string[],businessDayId:string|null,sourceId:string){
  if(!checkoutPointsEnabled()||!businessDayId||!customerIds.length)return;
  const paid=await tx.checkoutPointReceipt.findMany({where:{storeId:actor.storeId,businessDayId,customerId:{in:customerIds},earnedPoints:{gt:0}},select:{id:true,customerId:true},distinct:["customerId"]});
  for(const receipt of paid)await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"CHECKOUT_POINTS_REVIEW_REQUIRED",entityType:"CheckoutPointReceipt",entityId:receipt.id,metadata:{customerId:receipt.customerId,businessDayId,sourceId}},tx);
}
export async function acknowledgePointReview(db:Pick<PrismaClient,"$transaction">,raw:unknown,actor:PointActor){
  const input=acknowledgePointReviewInput.parse(raw);return operation(db,actor,"REVIEW_ACK",input,false,async tx=>{
    const currentActor=await staff(tx,actor);if(currentActor.role==="STAFF")throw new CheckoutPointError("責任者が確認してください。");
    const review=await tx.auditLog.findFirst({where:{id:input.reviewId,storeId:actor.storeId,action:"CHECKOUT_POINTS_REVIEW_REQUIRED"},select:{id:true,metadata:true}}),metadata=review?.metadata as Prisma.JsonObject|undefined;
    if(!review||metadata?.customerId!==input.customerId||typeof metadata.businessDayId!=="string")throw new CheckoutPointError("同じ店舗・会員の確認対象を選んでください。");
    if(await tx.auditLog.findFirst({where:{storeId:actor.storeId,action:"CHECKOUT_POINT_REVIEW_CONFIRMED",entityId:review.id},select:{id:true}}))return review.id;
    const day=await tx.businessDay.findFirst({where:{storeId:actor.storeId,id:metadata.businessDayId}});if(!day)throw new CheckoutPointError("営業日を確認してください。");
    const state=await readCheckoutPointState(tx,actor.storeId,input.customerId,day),offsets=emptyPointParts();for(const key of POINT_KEYS)offsets[key]=Math.min(0,state.target[key]-state.already[key]);
    await recordAuditLog({storeId:actor.storeId,actorStaffId:actor.staffId,action:"CHECKOUT_POINT_REVIEW_CONFIRMED",entityType:"PointReview",entityId:review.id,metadata:{customerId:input.customerId,businessDayId:day.id,reason:input.reason,offsets}},tx);return review.id;
  });
}
export async function readPointReviewQueue(db:PrismaClient,actor:PointActor){
  return db.$transaction(async tx=>{const row=await staff(tx,actor);if(row.role==="STAFF")throw new CheckoutPointError("責任者が確認してください。");const pending=await pendingPointReviewRows(tx,actor.storeId),customers=await tx.customer.findMany({where:{storeId:actor.storeId,id:{in:pending.items.map(r=>r.customerId)}},select:{id:true,internalName:true,customerCode:true}});return{items:pending.items.map(r=>({...r,customer:customers.find(c=>c.id===r.customerId)})),truncated:pending.truncated};});
}
