import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { checkoutPointsEnabled,readCouponGoals } from "@/features/points/checkout-service";
import { CouponGoalForm } from "@/features/points/rewards-forms";
export default async function PointRewardsPage({searchParams}:{searchParams:Promise<{notice?:string}>}){
  const actor=await requireRole(["OWNER"]);if(!checkoutPointsEnabled()||!prisma)notFound();
  const goals=await readCouponGoals(prisma,{storeId:actor.storeId,staffId:actor.id,sessionVersion:actor.sessionVersion}),params=await searchParams;
  return <div className="page-content business-page"><h1>累計ポイントのクーポン設定</h1><Link prefetch={false} href="/admin/customers" className="button button-secondary">会員一覧へ</Link>{params.notice==="saved"&&<p className="business-success" role="status">クーポン条件を保存しました。</p>}<p>特典の内容と必要ポイントはOWNERが設定します。累計の目標達成後、退店時に1人1回発行し、ポイントを減らしません。未設定の特典は発行しません。</p><details className="panel business-panel"><summary>クーポン条件を追加する</summary><CouponGoalForm requestKey={randomUUID()}/></details>{goals.map(g=><details className="panel business-panel" key={g.id}><summary>{g.threshold}pt：{g.title}{!g.isActive&&"（新規発行停止中）"}</summary><CouponGoalForm key={g.revision} goal={g} requestKey={randomUUID()}/></details>)}</div>;
}