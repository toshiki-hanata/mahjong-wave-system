import Link from "next/link";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { checkoutPointsEnabled,readPointReviewQueue } from "@/features/points/checkout-service";
export default async function PointReviewsPage(){
  const actor=await requireRole(["OWNER","MANAGER"]);if(!checkoutPointsEnabled()||!prisma)notFound();const data=await readPointReviewQueue(prisma,{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion});
  return <div className="page-content business-page"><h1>退店ポイントの訂正確認</h1><Link prefetch={false} href="/admin" className="button button-secondary">営業ホームへ</Link><p>退店後に成績や役満が訂正された記録です。ポイントの調整は理由付きで行い、発行済みクーポンは有効のまま扱います。確認を終えるとこの一覧から外れます。</p>{!data.items.length&&<p>最新の履歴に未確認の対象はありません。</p>}{data.items.map(row=><article key={row.id} className="panel business-panel"><h2>{row.customer?.internalName??"会員"}</h2><p>{row.customer?.customerCode}</p><Link prefetch={false} className="button button-primary" href={"/admin/customers/"+encodeURIComponent(row.customerId)+"/points"}>ポイントと訂正を確認する</Link></article>)}{data.truncated&&<p className="business-warning">直近200件の確認履歴から表示しています。さらに過去の対象は会員ごとの履歴で確認してください。</p>}</div>;
}