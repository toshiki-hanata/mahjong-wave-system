import Link from "next/link";
import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { reportSetRates } from "@/features/daily-reports/set-service";
import { ReportSetRatesForm } from "@/features/daily-reports/set-forms";
export default async function SetRatesPage({searchParams}:{searchParams:Promise<{notice?:string}>}){
 const staff=await requireRole(["OWNER"]);if(!prisma)return <p>データベースを確認してください。</p>;const tariff=await reportSetRates(prisma,{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion}),params=await searchParams;
 return <div className="page-content business-page"><h1>セット料金の設定</h1><Link className="button button-secondary" href="/admin/reports">日報一覧へ</Link>{params.notice==="saved"&&<p className="business-success" role="status">セット単価を保存しました。</p>}<p>1卓あたり15分単位。初期値は一般1時間1,400円、学生800円です。</p><ReportSetRatesForm key={tariff.revision} tariff={tariff} requestKey={randomUUID()}/></div>;
}
