"use client";
import { useState } from "react";
import { useRetryableActionState } from "@/components/forms/retryable-action";
import { DraftStatus,useUnsavedDraft } from "@/components/forms/draft-guard";
import { checkInStaffParticipantAction,type StaffParticipationState } from "@/app/admin/(protected)/staff-games/actions";
type Person={id:string;name:string;alreadyParticipating:boolean;privateCustomerReady?:boolean;currentMode?:"WORK"|"CUSTOMER"|null};
export function StaffParticipationForm({staff,requestKey,modesEnabled=false}:{staff:Person[];requestKey:string;modesEnabled?:boolean}){
 const [key,setKey]=useState(requestKey),[selected,setSelected]=useState(""),[mode,setMode]=useState<"WORK"|"CUSTOMER">("WORK"),[state,action,pending]=useRetryableActionState(checkInStaffParticipantAction,{} as StaffParticipationState),ready=useUnsavedDraft(Boolean(selected)),locked=pending||!ready;
 const person=staff.find(s=>s.id===selected),missingLink=mode==="CUSTOMER"&&!person?.privateCustomerReady;
 return <form action={action} className="business-controls"><DraftStatus dirty={Boolean(selected)} pending={pending}/><input type="hidden" name="requestKey" value={key}/>
 {modesEnabled&&<label>参加方法<select aria-label="参加方法" name="mode" value={mode} disabled={locked} onChange={e=>{setMode(e.target.value as "WORK"|"CUSTOMER");setKey(crypto.randomUUID());}}><option value="WORK">勤務として卓に参加</option><option value="CUSTOMER">お客さんとして私用で来店</option></select></label>}
 <label htmlFor="staff-participant-select">参加するスタッフ</label><select id="staff-participant-select" name="participantStaffId" value={selected} onChange={e=>{setSelected(e.target.value);setKey(crypto.randomUUID());}} disabled={locked} required><option value="">スタッフを選択</option>{staff.map(s=><option key={s.id} value={s.id} disabled={s.alreadyParticipating}>{s.name}{s.alreadyParticipating?(s.currentMode==="CUSTOMER"?"（お客さんとして来店中）":"（勤務で参加中）"):""}</option>)}</select>
 {modesEnabled&&<p>{mode==="WORK"?"勤務用の参加記録として待機へ追加します。出勤・給与の確定は日報で行います。":"連携済みの私用会員として待機へ追加します。勤務の記録は変更しません。"}切り替える際は卓から外し、現在の参加・来店を終了してください。</p>}
 {selected&&missingLink&&<p role="alert">私用の会員情報が未連携です。責任者に「スタッフ登録・私用会員の連携」で設定してもらってください。</p>}
 <button className="button button-primary" disabled={locked||!selected||missingLink}>{pending?"追加中…":mode==="CUSTOMER"?"お客さんとして受付":"勤務スタッフを待機に追加"}</button>{state.message&&<p className="business-error" role="alert">{state.message}</p>}</form>;
}
