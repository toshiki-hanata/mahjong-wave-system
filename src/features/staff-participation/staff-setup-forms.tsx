"use client";

import { useState } from "react";
import { DraftStatus, useUnsavedDraft } from "@/components/forms/draft-guard";
import { useRetryableActionState } from "@/components/forms/retryable-action";
import { createParticipationStaffAction, deactivateParticipationStaffAction, linkStaffCustomerAction } from "@/app/admin/(protected)/staff-games/setup/actions";

type StaffSetupState = { message?: string };
type StaffCustomer = { customerCode: string; internalName: string; isActive: boolean };

export function ParticipationStaffForm({ requestKey }: { requestKey: string }) {
  const [key] = useState(requestKey);
  const [name, setName] = useState("");
  const [differentPersonConfirmed, setDifferentPersonConfirmed] = useState(false);
  const [state, action, pending] = useRetryableActionState(createParticipationStaffAction, {} as StaffSetupState);
  const dirty = Boolean(name || differentPersonConfirmed);
  const ready = useUnsavedDraft(dirty || pending);
  const locked = pending || !ready;

  return <form action={action} className="report-form">
    <DraftStatus dirty={dirty} pending={pending} />
    <input type="hidden" name="requestKey" value={key} />
    <input type="hidden" name="reason" value="勤務参加・シフト専用スタッフを登録" />
    <label>スタッフ名<input name="name" required maxLength={80} autoComplete="off" value={name} disabled={locked} onChange={(event) => setName(event.target.value)} /></label>
    <p className="report-note">先に下のスタッフ一覧を確認してください。同じ人を重ねて登録しないでください。</p>
    <label className="business-confirm"><input type="checkbox" name="differentPersonConfirmed" checked={differentPersonConfirmed} disabled={locked} onChange={(event) => setDifferentPersonConfirmed(event.target.checked)} />同名のスタッフがいる場合、別人であることを確認しました</label>
    <button className="button button-primary" disabled={locked || !name.trim()}>{pending ? "登録中…" : "勤務参加・シフト用に登録"}</button>
    {state.message && <p className="business-error" role="alert">{state.message}</p>}
  </form>;
}

export function StaffCustomerLinkForm({ staffId, staffName, linkRevision, privateCustomer, requestKey }: {
  staffId: string;
  staffName: string;
  linkRevision: number;
  privateCustomer: StaffCustomer | null;
  requestKey: string;
}) {
  const [key] = useState(requestKey);
  const [revision] = useState(linkRevision);
  const [mode, setMode] = useState("existing");
  const [customerCode, setCustomerCode] = useState(privateCustomer?.customerCode ?? "");
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [state, action, pending] = useRetryableActionState(linkStaffCustomerAction, {} as StaffSetupState);
  const dirty = mode !== "existing" || customerCode !== (privateCustomer?.customerCode ?? "") || confirmed || Boolean(reason);
  const ready = useUnsavedDraft(dirty || pending);
  const locked = pending || !ready;

  return <form action={action} className="report-form">
    <DraftStatus dirty={dirty} pending={pending} />
    <input type="hidden" name="requestKey" value={key} />
    <input type="hidden" name="staffId" value={staffId} />
    <input type="hidden" name="expectedRevision" value={revision} />
    <label style={{ minWidth: 0 }}>私用会員の設定方法<select name="customerMode" style={{ minWidth: 0, maxWidth: "100%" }} value={mode} disabled={locked} onChange={(event) => { setMode(event.target.value); setConfirmed(false); }}>
      <option value="existing">既存の会員番号で連携する</option>
      <option value="new">未登録のため新規会員を作成</option>
    </select></label>
    {mode === "existing" ? <label>私用の会員番号<input name="customerCode" required maxLength={80} autoComplete="off" value={customerCode} disabled={locked} onChange={(event) => { setCustomerCode(event.target.value); setConfirmed(false); }} /></label> : <>
      <input type="hidden" name="customerCode" value="" />
      <p className="business-warning">{staffName}さんが会員名簿に未登録の場合だけ選んでください。新しい会員番号を発行し、私用会員として連携します。</p>
    </>}
    <p className="report-note">名前が一致しても自動で連携しません。スタッフ本人と会員名簿を照合してから保存してください。</p>
    <label className="business-confirm"><input type="checkbox" name="confirmed" required checked={confirmed} disabled={locked} onChange={(event) => setConfirmed(event.target.checked)} />スタッフ本人と会員名簿を照合し、{mode === "new" ? "既存会員がないこと" : "この会員番号が本人のものであること"}を確認しました</label>
    <label>設定・変更の理由<input name="reason" required maxLength={300} value={reason} disabled={locked} onChange={(event) => setReason(event.target.value)} /></label>
    {privateCustomer && <p className="report-note">現在の連携先を変更する場合は、変更理由も記録してください。</p>}
    <button className="button button-primary" disabled={locked || !confirmed || !reason.trim() || (mode === "existing" && !customerCode.trim())}>{pending ? "保存中…" : mode === "new" ? "新規会員を作成して連携" : "私用会員の連携を保存"}</button>
    {state.message && <p className="business-error" role="alert">{state.message}</p>}
  </form>;
}

export function DeactivateParticipationStaffForm({ staffId, staffName, requestKey }: { staffId: string; staffName: string; requestKey: string }) {
  const [key] = useState(requestKey);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [state, action, pending] = useRetryableActionState(deactivateParticipationStaffAction, {} as StaffSetupState);
  const dirty = confirmed || Boolean(reason);
  const ready = useUnsavedDraft(dirty || pending);
  const locked = pending || !ready;

  return <form action={action} className="report-form">
    <DraftStatus dirty={dirty} pending={pending} />
    <input type="hidden" name="requestKey" value={key} />
    <input type="hidden" name="staffId" value={staffId} />
    <p className="business-warning">退職や登録ミスの場合に、{staffName}さんを勤務参加・シフト用のスタッフとして無効にします。現在の勤務参加を終了してから操作してください。</p>
    <p className="report-note">過去の参加・シフトの履歴と、連携している私用会員は残ります。</p>
    <label className="business-confirm"><input type="checkbox" name="confirmed" required checked={confirmed} disabled={locked} onChange={(event) => setConfirmed(event.target.checked)} />無効にするスタッフ本人と、勤務参加が終了していることを確認しました</label>
    <label>無効化の理由<input name="reason" required maxLength={300} value={reason} disabled={locked} onChange={(event) => setReason(event.target.value)} /></label>
    <button className="button button-secondary" disabled={locked || !confirmed || !reason.trim()}>{pending ? "保存中…" : "このスタッフを無効にする"}</button>
    {state.message && <p className="business-error" role="alert">{state.message}</p>}
  </form>;
}
