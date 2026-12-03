import "server-only";
import type { Prisma } from "@prisma/client";
import { staffModesEnabled } from "@/features/staff-participation/staff-mode-policy";
import { z } from "zod";
import { POINT_KEYS,MAX_POINTS,pointPartsSchema,emptyPointParts,pointTargets } from "./checkout-policy";
const offset=z.number().int().min(-MAX_POINTS).max(0);
const offsetsSchema=z.object({visit:offset,streak:offset,fiveGames:offset,tops:offset,yakuman:offset});
export async function readCheckoutPointState(tx:Prisma.TransactionClient,storeId:string,customerId:string,day:{id:string;openedAt:Date}){
  const previousDay=await tx.businessDay.findFirst({where:{storeId,openedAt:{lt:day.openedAt}},orderBy:[{openedAt:"desc"},{id:"desc"}],select:{id:true}});
  const consecutive=previousDay?Boolean(await tx.visit.findFirst({where:{storeId,customerId,businessDayId:previousDay.id,...(staffModesEnabled()?{staffPrivate:false}:{})},select:{id:true}})):false;
  const where:Prisma.GamePlayerResultWhereInput={storeId,customerId,...(staffModesEnabled()?{visit:{is:{staffPrivate:false}}}:{}),game:{storeId,businessDayId:day.id,status:"CONFIRMED"}};
  const[games,tops,yakuman,receipts,acknowledgements,current]=await Promise.all([
    tx.gamePlayerResult.count({where}),tx.gamePlayerResult.count({where:{...where,rank:1}}),
    tx.pointYakumanDay.findUnique({where:{storeId_customerId_businessDayId:{storeId,customerId,businessDayId:day.id}}}),
    tx.checkoutPointReceipt.findMany({where:{storeId,customerId,businessDayId:day.id},select:{breakdown:true},take:2001}),
    tx.auditLog.findMany({where:{storeId,action:"CHECKOUT_POINT_REVIEW_CONFIRMED",AND:[{metadata:{path:["customerId"],equals:customerId}},{metadata:{path:["businessDayId"],equals:day.id}}]},select:{metadata:true},take:2001}),
    tx.pointLedgerEntry.aggregate({where:{storeId,customerId},_sum:{delta:true},_count:{_all:true}})
  ]);
  if(receipts.length>2000||acknowledgements.length>2000)throw Error("Point history limit exceeded");
  const already=emptyPointParts();
  for(const row of receipts){const parts=pointPartsSchema.parse(row.breakdown);for(const key of POINT_KEYS)already[key]+=parts[key];}
  for(const row of acknowledgements){const metadata=row.metadata as Prisma.JsonObject;const parts=offsetsSchema.parse(metadata.offsets);for(const key of POINT_KEYS)already[key]+=parts[key];}
  for(const key of POINT_KEYS)if(!Number.isSafeInteger(already[key])||already[key]<0)throw Error("Invalid acknowledged point history");
  return{target:pointTargets({consecutive,games,tops,yakuman:yakuman?.count??0}),already,current};
}
export async function pendingPointReviewRows(tx:Prisma.TransactionClient,storeId:string,customerId?:string){
  const rows=await tx.auditLog.findMany({where:{storeId,action:"CHECKOUT_POINTS_REVIEW_REQUIRED",...(customerId?{metadata:{path:["customerId"],equals:customerId}}:{})},orderBy:[{createdAt:"desc"},{id:"desc"}],take:201,select:{id:true,metadata:true,createdAt:true}});
  const confirmed=rows.length?await tx.auditLog.findMany({where:{storeId,action:"CHECKOUT_POINT_REVIEW_CONFIRMED",entityId:{in:rows.map(r=>r.id)}},select:{entityId:true}}):[];
  const done=new Set(confirmed.map(r=>r.entityId));
  return{items:rows.slice(0,200).filter(r=>!done.has(r.id)).map(r=>({id:r.id,createdAt:r.createdAt,customerId:String((r.metadata as Prisma.JsonObject)?.customerId??""),businessDayId:String((r.metadata as Prisma.JsonObject)?.businessDayId??"")})),truncated:rows.length>200};
}