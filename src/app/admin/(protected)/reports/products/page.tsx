import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { reportProducts } from "@/features/daily-reports/inventory-service";
import { ReportProductForm } from "@/features/daily-reports/inventory-forms";
export default async function ReportProductsPage({searchParams}:{searchParams:Promise<{notice?:string}>}){
 const staff=await requireRole(["OWNER"]);if(!prisma)return <p>データベースを確認してください。</p>;const products=await reportProducts(prisma,{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion}),params=await searchParams,key=randomUUID();
 return <div className="page-content business-page"><h1>商品・在庫設定</h1><Link className="button button-secondary" href="/admin/reports">日報一覧へ</Link>{params.notice==="saved"&&<p className="business-success" role="status">商品設定を保存しました。</p>}<details className="panel business-panel"><summary>商品を追加する</summary><ReportProductForm key={key} requestKey={key}/></details>{products.map(p=><details className="panel business-panel" key={p.id}><summary>{p.name} ／ 現在{p.stockQuantity}個{!p.isActive&&"（無効）"}</summary><ReportProductForm key={p.id+":"+p.revision} product={p} requestKey={randomUUID()}/></details>)}</div>;
}
