import Link from "next/link";
import { requireRole } from "@/lib/auth/current-staff";
import { visitOperationRoles } from "@/features/visits/visit-permissions";
import { qrReceptionEnabled } from "@/features/qr-reception/policy";
export default async function ReceptionPage() {
 await requireRole(visitOperationRoles);
 return <div className="page-content"><header className="business-heading"><h1>お客さんの受付</h1><p>受付の方法を選んでください。</p></header><Link href="/admin" prefetch={false}>← 営業ホーム</Link>
 <nav className="guided-entry" aria-label="受付の方法"><Link href="/admin/reception/search" prefetch={false}><strong>登録済みのお客さん</strong><span>名前・会員番号を検索して受付</span></Link><Link href="/admin/reception/new" prefetch={false}><strong>初めてのお客さん</strong><span>登録して来店受付</span></Link>{qrReceptionEnabled() && <Link href="/admin/reception-qr" prefetch={false}><strong>店内QR・受付申請</strong><span>QRを表示・届いた申請を確認</span></Link>}<Link href="/admin/reception/staff" prefetch={false}><strong>スタッフの勤務参加・私用来店</strong><span>シフト外の参加・勤務と私用の切替</span></Link></nav>
 </div>;
}
