import "server-only";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { readStaffCheckout,type PointActor,readCheckoutCustomer,readPointReviewQueue,checkoutPointsEnabled } from "./checkout-service";
import { YakumanDayForm,RedeemCouponForm,AcknowledgePointReviewForm } from "./rewards-forms";
export type CheckoutSummary=Awaited<ReturnType<typeof readCheckoutCustomer>>;
const names={visit:"来店",streak:"連続来店",fiveGames:"5ゲームごと",tops:"1着",yakuman:"役満"} as const;
export function CheckoutThanks({data}:{data:CheckoutSummary}){
  if(data?.staffPrivateCheckout)return <section className="panel business-panel" aria-label="退店の確認"><h1>ご来店ありがとうございました</h1><p>対局の記録を保存しました。</p></section>;
  if(!data?.receipt)return null;const receipt=data.receipt;
  return <section className="panel business-panel" aria-label="退店ポイント"><h1>ご来店ありがとうございました</h1><p>今回 <strong>{receipt.earnedPoints}pt</strong> 付与しました。</p><p>現在の累計 <strong>{data.balance.toLocaleString("ja-JP")}pt</strong></p><ul>{Object.entries(receipt.breakdown).filter(([,value])=>value>0).map(([key,value])=><li key={key}>{names[key as keyof typeof names]}：{value}pt</li>)}</ul>{data.next?<p>次のクーポン「{data.next.title}」まであと<strong>{data.next.remaining}pt</strong>。{data.next.description}{data.next.remaining===0&&" 次の退店確定時に発行します。"}</p>:<p>次の特典は未設定です。</p>}</section>;
}
export function MemberCoupons({data}:{data:CheckoutSummary}){
  if(!data||(data.pointsExcluded&&!data.coupons.length))return null;return <section className="panel business-panel"><h2>クーポン</h2><p>{data.pointsExcluded?"以前に取得した特典です。":"累計ポイントの目標達成で発行します。ポイントは減りません。"}利用するときは退店後に店員へ提示してください。</p>{!data.coupons.length&&<p>発行済みのクーポンはありません。</p>}{data.coupons.map(c=><article className="panel business-panel" key={c.id}><h3>{c.title}</h3><p>{c.description}</p><p>{c.threshold}pt達成 ／ {c.redeemedAt?"利用済み":"未利用・店員へ提示"}</p></article>)}{data.next&&<p>次は{data.next.threshold}ptで「{data.next.title}」 ／ あと{data.next.remaining}pt</p>}<p>最新100件を表示します。</p></section>;
}
export async function StaffPointRewards({database,actor,customerId}:{database:PrismaClient;actor:PointActor;customerId:string}){
  const data=await readStaffCheckout(database,actor,customerId);if(!data)return null;
  return <section className="panel business-panel"><h2>退店ポイント・役満・クーポン</h2>{data.canConfigure&&<Link prefetch={false} href="/admin/point-rewards" className="button button-secondary">クーポン条件の設定</Link>}<p>{data.summary?.pointsExcluded?"スタッフの私用来店は自動ポイント付与の対象外です。過去のポイント・特典は保持します。":"来店1pt、連続来店1pt、5ゲームごと1pt、1着1回1pt、役満1回5pt。退店時に当日の未付与分をまとめて記録します。"}</p>{data.needsReview&&<p className="business-warning">退店後の成績・役満訂正による確認記録があります。責任者が履歴とポイントを確認してください。</p>}{data.canReview&&<Link prefetch={false} href="/admin/point-reviews" className="button button-secondary">退店後の訂正確認一覧</Link>}{data.pendingReviews.map(review=><details key={review.id}><summary>退店後の訂正を確認する</summary>{data.canReview?<AcknowledgePointReviewForm customerId={customerId} reviewId={review.id} requestKey={randomUUID()}/>:<p>OWNER/MANAGERへ確認を依頼してください。</p>}</details>)}{!data.summary?.pointsExcluded&&data.businessDayId&&data.isActive&&<details><summary>この営業日の役満を確認する</summary><YakumanDayForm key={data.yakumanRevision} customerId={customerId} businessDayId={data.businessDayId} count={data.yakumanCount} revision={data.yakumanRevision} requestKey={randomUUID()}/></details>}<CheckoutThanks data={data.summary}/>{data.summary?.coupons.map(c=><article key={c.id} className="panel business-panel"><h3>{c.title}</h3><p>{c.description}</p><p>{c.threshold}pt達成 ／ {c.redeemedAt?"利用済み":"未利用"}</p>{!c.redeemedAt&&data.isActive&&<RedeemCouponForm customerId={customerId} couponId={c.id} requestKey={randomUUID()}/>}</article>)}<p>クーポンの利用済み記録ではポイントを減らしません。現金交付などは特典内容を確認し、日報へ別途記録してください。</p></section>;
}
export async function StaffCheckoutNotice({database,actor,visitId}:{database:PrismaClient;actor:PointActor;visitId:string}){
  if(visitId.length>200)return null;const visit=await database.visit.findFirst({where:{id:visitId,storeId:actor.storeId},select:{customerId:true}});if(!visit)return null;const data=await readStaffCheckout(database,actor,visit.customerId);if(!data)return null;
  return <div className="visit-notice"><CheckoutThanks data={data.summary}/><Link prefetch={false} href={"/admin/customers/"+encodeURIComponent(visit.customerId)+"/points"}>ポイント・役満・クーポンを確認</Link></div>;
}
export async function PointReviewAlert({database,actor,role}:{database:PrismaClient|null;actor:PointActor;role:string}){
  if(!database||!checkoutPointsEnabled()||!["OWNER","MANAGER"].includes(role))return null;
  const data=await readPointReviewQueue(database,actor);if(!data.items.length&&!data.truncated)return null;
  return <p className="business-warning" role="alert">退店ポイントの訂正確認があります。<Link prefetch={false} href="/admin/point-reviews">責任者の確認一覧を開く</Link></p>;
}
