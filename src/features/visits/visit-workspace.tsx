import { staffModesEnabled } from "@/features/staff-participation/staff-mode-policy";
import { StaffCheckoutNotice } from "@/features/points/rewards-panels";
import { StaffParticipationForm } from "@/features/staff-participation/staff-participation-form";
import { getAvailableStaffParticipants } from "@/features/staff-participation/staff-participation-queries";
import { participantName } from "@/features/staff-participation/participant-policy";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { VisitStatus } from "@prisma/client";
import { CheckInButton } from "@/features/visits/visit-action-buttons";
import { getOpenVisits, getVisitStatusCounts, formatVisitDateTime } from "@/features/visits/visit-queries";
import { normalizeCustomerSearchTerm, searchCustomers } from "@/features/customers/customer-search";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { visitOperationRoles } from "@/features/visits/visit-permissions";
import { QuickReceptionForm } from "@/features/visits/quick-reception-form";



export type VisitsPageProps = { searchParams: Promise<{ q?: string | string[]; notice?: string | string[]; changed?:string|string[]; receipt?: string | string[] }> };

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

const statusLabel = { WAITING: "待機中", PLAYING: "対局中", CHECKED_OUT: "退店済み" } as const;

export async function VisitWorkspace({ searchParams, mode = "list" }: VisitsPageProps & { mode?: "list" | "search" | "new" | "staff" }) {
  const staff = await requireRole(visitOperationRoles);
  const params = await searchParams;
  const query = normalizeCustomerSearchTerm(first(params.q));
  if (mode === "list" && query) mode = "search";
  const title = { list: "来店中・退店", search: "登録済みのお客さんを受付", new: "初めてのお客さんを登録・受付", staff: "スタッフの勤務参加・私用来店" }[mode];
  const guidance = { list: "来店中の方を確認し、退店する方の「退店へ」を押してください。", search: "お名前・会員番号で検索し、該当する方の「来店受付」を押してください。", new: "お名前を入力して登録・受付します。登録済みの方は検索から受付してください。", staff: "勤務参加か私用来店を選んで受付します。切り替える場合は現在の参加を終了してください。" }[mode];
  const notice = first(params.notice);
  const [visits, counts, customers, availableStaff] = await Promise.all([
    mode === "new" ? Promise.resolve([]) : getOpenVisits(prisma, staff.storeId),
    mode === "list" ? getVisitStatusCounts(prisma, staff.storeId) : Promise.resolve(null),
    mode === "search" && prisma && query ? searchCustomers(prisma, staff.storeId, query, { limit: 20, includeInactive: true }) : Promise.resolve([]),
    mode === "staff" ? getAvailableStaffParticipants(prisma, staff.storeId) : Promise.resolve([]),
  ]);
  const waitingVisits = visits.filter((visit) => visit.status === VisitStatus.WAITING);
  const playingVisits = visits.filter((visit) => visit.status === VisitStatus.PLAYING);
  const staffRequestKey = randomUUID();
  const openCustomerIds = new Set(visits.map((visit) => visit.customer.id));

  return <div className="page-content visits-page">
    <header className="visits-heading">
      <div>
        <p className="eyebrow">STORE OPERATIONS</p>
        <h1>{title}</h1>
        <p className="visits-subtitle">{guidance}</p>
      </div>
      {mode === "list" && <Link className="button button-secondary" href="/admin/tables" prefetch={false}>卓に配置する →</Link>}
    </header>

    <nav className="operation-flow-nav" aria-label="戻る・次の操作">{mode === "list" ? <><Link href="/admin" prefetch={false}>営業ホームへ戻る</Link><Link href="/admin/reception" prefetch={false}>お客さんを受付する</Link></> : <Link href="/admin/reception" prefetch={false}>受付メニューへ戻る</Link>}</nav>
    {notice === "staff-guest-joined" && <p className="visit-notice" role="status">私用の会員情報で来店受付しました。</p>}
    {notice === "staff-joined" && <p className="visit-notice" role="status">スタッフを待機に追加しました。卓画面で席を選択できます。</p>}
    {notice === "checked-out" && <p className="visit-notice" role="status">退店が完了しました。</p>}
    {notice==="checked-out"&&process.env.CHECKOUT_POINTS_ENABLED==="true"&&prisma&&first(params.receipt)&&<StaffCheckoutNotice database={prisma} actor={{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion}} visitId={first(params.receipt)}/>}
    {!prisma && <p className="visit-notice" role="status">データベースに接続できません。</p>}



    {mode === "list" && <section className="visit-count-grid" aria-label="現在の来店状況">
      <article className="visit-count-card visit-count-total"><span>来店・参加人数</span><strong>{counts?.total ?? "—"}<small>名</small></strong></article>
      <article className="visit-count-card visit-count-waiting"><span>待機中</span><strong>{counts?.waiting ?? "—"}<small>名</small></strong></article>
      <article className="visit-count-card visit-count-playing"><span>対局中</span><strong>{counts?.playing ?? "—"}<small>名</small></strong></article>
    </section>}

    {mode === "search" && <section className="panel visit-search-panel">
      <div className="visit-section-heading"><div><h2>登録済みのお客さんを検索</h2><p>お名前・呼び名・会員番号で探せます。無効の登録も表示します。</p></div></div>
      <form action="/admin/reception/search" className="visit-customer-search" method="get" data-confirm-leave>
        <label htmlFor="visit-customer-query">お名前・呼び名・会員番号</label>
        <div><input id="visit-customer-query" name="q" type="search" maxLength={100} defaultValue={query} placeholder="例：佐藤、W0001" /><button className="button button-primary" type="submit">検索</button></div>
      </form>
      {query && <div className="visit-search-results" aria-live="polite">
        {customers.length === 0 ? <p className="visit-empty">登録が見つかりません。検索語を変えるか、新規登録へ進んでください。</p> : customers.map((customer) => <article className="visit-customer-result" key={customer.id}>
          <div><strong>{customer.internalName}</strong><span>会員番号: {customer.customerCode}{!customer.isActive ? " · 無効" : ""}</span></div>
          {openCustomerIds.has(customer.id) ? <span className="visit-action-result">受付済み</span> : customer.isActive ? <CheckInButton customerId={customer.id} /> : <Link className="button button-secondary" href={`/admin/customers/${customer.id}`}>顧客情報を確認</Link>}
        </article>)}
        {customers.length === 20 && <p className="reception-help">最大20件を表示しています。お名前や会員番号を追加して絞り込んでください。</p>}
      </div>}
    <Link href="/admin/reception/new" prefetch={false}>初めてのお客さんの登録へ →</Link></section>}

    {mode === "new" && <section className="panel visit-search-panel" aria-labelledby="quick-reception-title">
      <div className="visit-section-heading"><div><h2 id="quick-reception-title">初めてのお客さんを登録・受付</h2><p>入力するのはお名前だけ。登録後すぐに待機中へ追加します。</p></div></div>
      <QuickReceptionForm key={query} initialRequestId={randomUUID()} initialName={query} />
    <Link href="/admin/reception/search" prefetch={false}>登録済みか検索する →</Link></section>}

    {mode === "staff" && <section className="panel business-panel"><h2>スタッフの勤務参加・私用来店</h2><p>当日のシフトは営業開始時に勤務として待機へ追加します。シフトがない日の参加は、勤務か私用かを選んでください。既に来店・参加中なら、一度終了してから切り替えます。</p>{staffModesEnabled()&&(staff.role==="OWNER"||staff.role==="MANAGER")&&<p><Link href="/admin/staff-games/setup" prefetch={false}>スタッフ登録・私用会員の連携へ</Link></p>}<StaffParticipationForm key={"staff-join-"+(first(params.changed)||"initial")} modesEnabled={staffModesEnabled()} requestKey={staffRequestKey} staff={availableStaff.map(person=>{const working=visits.some(v=>v.customer.participantStaffId===person.id),privateVisit=person.privateCustomerId?visits.some(v=>v.customer.id===person.privateCustomerId):false;return{...person,alreadyParticipating:working||privateVisit,currentMode:working?"WORK":privateVisit?"CUSTOMER":null};})} /><Link className="text-link" href="/admin/staff-games">スタッフ成績・参加本数へ →</Link></section>}

    {mode === "list" && <section className="visit-open-section" aria-labelledby="open-visits-title">
      <div className="visit-section-heading visit-list-heading"><div><h2 id="open-visits-title">来店・スタッフ参加一覧</h2><p>退店・参加終了が済んでいない方を表示します。日付が変わっても引き継ぎます。</p></div><span className="visit-open-count">{counts?.total ?? 0}名</span></div>
      <div className="visit-status-columns">
        {[{ status: VisitStatus.WAITING, visits: waitingVisits }, { status: VisitStatus.PLAYING, visits: playingVisits }].map((group) => <section className="panel visit-status-panel" key={group.status}>
          <header><h3>{statusLabel[group.status]}</h3><span>{group.visits.length}</span></header>
          {group.visits.length === 0 ? <p className="visit-empty">該当する来店はありません。</p> : <ul className="visit-list">{group.visits.map((visit) => <li className="visit-list-row" id={`visit-${visit.id}`} key={visit.id}>
            <div className="visit-customer-info"><strong>{participantName(visit.customer)}</strong><span>{visit.customer.participantStaffId ? "スタッフ参加" : visit.customer.customerCode}</span><time dateTime={visit.checkedInAt.toISOString()}>受付 {formatVisitDateTime(visit.checkedInAt, staff.storeTimezone)}</time></div>
            {visit.status === VisitStatus.WAITING ? <Link className="button button-secondary" href={"/admin/visits/"+encodeURIComponent(visit.id)} prefetch={false}>{visit.customer.participantStaffId ? "参加を終了" : "退店へ"}</Link> : <p className="visit-playing-hint">卓から外して待機中に戻してから退店・参加終了できます。</p>}
          </li>)}</ul>}
        </section>)}
      </div>
    </section>}
  </div>;
}
