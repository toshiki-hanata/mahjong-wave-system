import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { logSecurityEvent } from "@/lib/security/security-log";
import { readStaffSetup, staffModesEnabled } from "@/features/staff-participation/staff-setup-service";
import { DeactivateParticipationStaffForm, ParticipationStaffForm, StaffCustomerLinkForm } from "@/features/staff-participation/staff-setup-forms";
import "@/features/daily-reports/reports.css";

function SetupLinks() {
  return <nav className="business-links" aria-label="関連する画面">
    <Link prefetch={false} className="button button-secondary" href="/admin/reception/staff">勤務参加・私用来店へ</Link>
    <Link prefetch={false} className="button button-secondary" href="/admin/schedules">シフト作成へ</Link>
    <Link prefetch={false} className="button button-secondary" href="/admin/customers">会員名簿・顧客登録へ</Link>
  </nav>;
}

export default async function StaffSetupPage({ searchParams }: { searchParams: Promise<{ notice?: string; changed?: string }> }) {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  if (!staffModesEnabled() || !prisma) return <div className="page-content business-page"><h1>スタッフ登録・私用会員の設定</h1><p>この機能は準備中です。</p><SetupLinks /></div>;
  const search = await searchParams;
  const formKey = typeof search.changed === "string" && /^[a-f0-9-]{36}$/.test(search.changed) ? search.changed : "initial";
  let data: Awaited<ReturnType<typeof readStaffSetup>>;
  try {
    data = await readStaffSetup(prisma, { storeId: actor.storeId, staffId: actor.id, sessionVersion: actor.sessionVersion });
  } catch {
    logSecurityEvent("REQUEST_ERROR", "error");
    return <div className="page-content business-page"><h1>スタッフ登録・私用会員の設定</h1><p className="business-error" role="alert">スタッフと会員の設定を確認できませんでした。接続状態を確認して、画面を更新してください。</p><SetupLinks /></div>;
  }

  return <div className="page-content business-page">
    <header className="business-heading"><p className="eyebrow">STAFF SETUP</p><h1>スタッフ登録・私用会員の設定</h1><p>勤務参加・シフトに使うスタッフと、私用で来店するときの会員を設定します。</p></header>
    <SetupLinks />
    {search.notice === "staff-created" && <p className="business-success" role="status">勤務参加・シフト用のスタッフを登録しました。</p>}
    {search.notice === "customer-linked" && <p className="business-success" role="status">私用会員の連携を保存しました。</p>}
    {search.notice === "deactivated" && <p className="business-success" role="status">勤務参加・シフト用のスタッフを無効にしました。履歴と私用会員は残しています。</p>}
    <section className="panel business-panel" aria-labelledby="staff-mode-guide">
      <h2 id="staff-mode-guide">勤務と私用の使い分け</h2>
      <p>勤務中はスタッフとして参加し、私用で来店するときは連携した会員番号を使います。勤務参加と私用来店で、同じ人を同時に待機させることはできません。</p>
      <p>私用に切り替えるときは、受付で勤務参加を終了してから、私用会員として来店受付してください。対局中は先に対局を終了してください。</p>
    </section>
    {data.canCreate ? <section className="panel business-panel" aria-labelledby="create-participation-staff">
      <h2 id="create-participation-staff">勤務参加・シフト用のスタッフを登録</h2>
      <p>オーナーがスタッフ名を登録します。勤務参加・シフト専用で、管理画面へログインできません。ログインIDやパスワードの入力は不要です。</p>
      <ParticipationStaffForm key={"create:" + formKey} requestKey={randomUUID()} />
    </section> : <p>新しい勤務参加・シフト用スタッフの登録はオーナーが行います。マネージャーは登録済みスタッフの私用会員を設定できます。</p>}
    <section aria-labelledby="staff-private-customers">
      <h2 id="staff-private-customers">スタッフ一覧・私用会員</h2>
      <p>既に会員登録しているスタッフは、会員名簿で番号を確認し、既存会員へ連携してください。</p>
      {!data.staff.length && <p>登録済みのスタッフはいません。</p>}
      {data.staff.map((person) => <article className="panel business-panel" key={person.id}>
        <h3 style={{ overflowWrap: "anywhere" }}>{person.name}{!person.isActive && <span className="participant-staff-badge">無効</span>}</h3>
        <p>{person.loginEnabled ? "管理画面へのログインあり" : "管理画面へのログインなし・勤務参加／シフト用"}</p>
        {person.privateCustomer ? <p>私用会員：{person.privateCustomer.customerCode} · {person.privateCustomer.internalName}{!person.privateCustomer.isActive && "（無効な会員）"}</p> : <p>私用会員：未連携</p>}
        {person.isActive ? <details><summary>私用会員を{person.privateCustomer ? "確認・変更する" : "設定する"}</summary>
          <StaffCustomerLinkForm key={person.id + ":" + person.linkRevision + ":" + formKey} staffId={person.id} staffName={person.name} linkRevision={person.linkRevision} privateCustomer={person.privateCustomer} requestKey={randomUUID()} />
        </details> : <p className="report-note">無効なスタッフの私用会員は変更できません。</p>}
        {data.canCreate && person.isActive && !person.loginEnabled && <details><summary>退職・登録ミスのスタッフを無効にする</summary>
          <DeactivateParticipationStaffForm key={"deactivate:" + person.id + ":" + formKey} staffId={person.id} staffName={person.name} requestKey={randomUUID()} />
        </details>}
      </article>)}
    </section>
  </div>;
}
