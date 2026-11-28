"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/current-staff";
import { requireStaffActionPermit } from "@/lib/auth/staff-action-permit";
import { prisma } from "@/lib/prisma";
import { logSecurityEvent } from "@/lib/security/security-log";
import { checkoutPointsEnabled,CheckoutPointError,acknowledgePointReview,saveCouponGoal,saveYakumanDay,redeemPointCoupon } from "@/features/points/checkout-service";
export type RewardFormState={message?:string};
function failed(error:unknown):RewardFormState{if(error instanceof CheckoutPointError)return{message:error.message};logSecurityEvent("REQUEST_ERROR","error");return{message:"保存できませんでした。入力と最新の記録を確認してください。"};}
function text(f:FormData,key:string){return String(f.get(key)??"");}
function configured(){return checkoutPointsEnabled()&&Boolean(prisma);}
export async function saveCouponGoalAction(_state:RewardFormState,f:FormData):Promise<RewardFormState>{
  const actor=await requireRole(["OWNER"]);if(!configured())return{message:"クーポン設定は準備中です。"};await requireStaffActionPermit(actor);
  try{await saveCouponGoal(prisma!,{id:text(f,"id")||undefined,requestKey:f.get("requestKey"),expectedRevision:Number(f.get("revision")),threshold:Number(f.get("threshold")),title:f.get("title"),description:text(f,"description"),isActive:f.get("isActive")==="on",reason:f.get("reason")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return failed(e);}
  revalidatePath("/admin/point-rewards");revalidatePath("/member");redirect("/admin/point-rewards?notice=saved");
}
export async function saveYakumanDayAction(_state:RewardFormState,f:FormData):Promise<RewardFormState>{
  const actor=await requireRole(["OWNER","MANAGER","STAFF"]);if(!configured())return{message:"退店ポイントは準備中です。"};await requireStaffActionPermit(actor);const customerId=text(f,"customerId");
  try{await saveYakumanDay(prisma!,{customerId,businessDayId:f.get("businessDayId"),requestKey:f.get("requestKey"),expectedRevision:Number(f.get("revision")),count:Number(f.get("count")),confirmed:f.get("confirmed")==="on",reason:f.get("reason")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return failed(e);}
  revalidatePath("/admin/customers/"+customerId+"/points");redirect("/admin/customers/"+encodeURIComponent(customerId)+"/points?notice=yakuman");
}
export async function redeemPointCouponAction(_state:RewardFormState,f:FormData):Promise<RewardFormState>{
  const actor=await requireRole(["OWNER","MANAGER","STAFF"]);if(!configured()||f.get("confirmed")!=="on")return{message:"本人と特典の利用内容を確認してください。"};await requireStaffActionPermit(actor);const customerId=text(f,"customerId");
  try{await redeemPointCoupon(prisma!,{customerId,couponId:f.get("couponId"),requestKey:f.get("requestKey")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return failed(e);}
  revalidatePath("/admin/customers/"+customerId+"/points");revalidatePath("/member");redirect("/admin/customers/"+encodeURIComponent(customerId)+"/points?notice=coupon-used");
}
export async function acknowledgePointReviewAction(_state:RewardFormState,f:FormData):Promise<RewardFormState>{
  const actor=await requireRole(["OWNER","MANAGER"]);if(!configured())return{message:"退店ポイントは準備中です。"};await requireStaffActionPermit(actor);const customerId=text(f,"customerId");
  try{await acknowledgePointReview(prisma!,{customerId,reviewId:f.get("reviewId"),requestKey:f.get("requestKey"),confirmed:f.get("confirmed")==="on",reason:f.get("reason")},{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});}catch(e){return failed(e);}
  revalidatePath("/admin");revalidatePath("/admin/point-reviews");revalidatePath("/admin/customers/"+customerId+"/points");redirect("/admin/customers/"+encodeURIComponent(customerId)+"/points?notice=reviewed");
}