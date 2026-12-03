import Link from "next/link";
import type { OperationalDashboardData } from "./get-dashboard-data";
export function OperationalDashboard({ data, staffName }: { data: OperationalDashboardData | null; staffName: string; timezone: string; showRankings: boolean }) {
 return <div className="page-content operations-home">
 <header className="business-heading"><p className="eyebrow">STORE OPERATIONS</p><h1>営業ホーム</h1><p>{staffName}さん、行う操作を選んでください。</p></header>
 {!data && <p role="alert">営業状況を取得できません。接続を確認してから操作してください。</p>}
 {data?.currentDay && <p className="business-badge is-open">{data.currentDay.label} 開始の営業</p>}
 <nav className="guided-entry" aria-label="主な業務">
 <Link href="/admin/reception" prefetch={false}><strong>お客さんの受付</strong><span>登録済み・初めてのお客さん・店内QR</span></Link>
 <Link href="/admin/tables" prefetch={false}><strong>卓・結果入力</strong><span>卓を始める・順位を入れる・メンバー交代</span></Link>
 <Link href="/admin/visits" prefetch={false}><strong>来店中・退店</strong><span>待機 {data?.waiting ?? "—"}人 ／ 対局中 {data?.playing ?? "—"}人</span></Link>
 <Link href="/admin/business-days/close" prefetch={false}><strong>営業終了</strong><span>残っている卓・来店と今日の記録を確認</span></Link>
 </nav><p className="reception-help">シフト・設定・過去の集計はメニューから確認できます。</p>
 </div>;
}
