import Link from "next/link";
import { notFound } from "next/navigation";
import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { tableOperationRoles, tableManagementRoles } from "./table-permissions";
import { getTablePageData } from "./table-queries";
import { CreateTableForm, DeactivateTableForm, EndTableForm, StartTableForm, TableMasterForm } from "./table-actions";
import { MemberChangeForm } from "./member-change-form";
import { seatingToken } from "./seat-snapshot";
import { participantName } from "@/features/staff-participation/participant-policy";
import { formatVisitDateTime } from "@/features/visits/visit-queries";

export type TablePageProps = { searchParams: Promise<{ error?:string;inactive?:string;state?:string|string[];notice?:string }> };
type Mode = "list" | "start" | "session" | "change" | "end" | "history" | "settings";
export async function TableWorkspace({mode="list", target, searchParams=Promise.resolve({})}: {mode?:Mode;target?:string;searchParams?:TablePageProps["searchParams"]}) {
 const staff=await requireRole(mode==="settings"?tableManagementRoles:tableOperationRoles);
 const params=await searchParams;
 const data=await getTablePageData(prisma,staff.storeId);
 const canManage=staff.role==="OWNER"||staff.role==="MANAGER";
 const active=data.tables.filter(t=>t.isActive), free=active.filter(t=>t.sessions.length);
 const state=params.state==="available"||params.state==="free"?params.state:"all";
 const selected=mode==="start"?data.tables.find(t=>t.id===target&&t.isActive):data.tables.find(t=>t.sessions.some(s=>s.id===target));
 if(["start","session","change","end"].includes(mode)&&prisma&&!selected)notFound();
 const session=selected?.sessions[0], seats=session?.seats??[];
 const sessionHref=session?"/admin/tables/session/"+encodeURIComponent(session.id):"/admin/tables";
 const title={list:"卓一覧",start:"メンバー・席を決める",session:"卓の操作",change:"メンバー交代・席替え",end:"卓を終了する",history:"卓・半荘の履歴",settings:"卓の設定"}[mode];
 const filtered=active.filter(t=>state==="all"||(state==="free"?t.sessions.length>0:t.sessions.length===0));
 return <div className="page-content tables-page">
 <header className="tables-heading"><div><p className="eyebrow">STORE OPERATIONS</p><h1>{title}</h1>{selected&&<h2>{selected.name}</h2>}</div></header>
 <nav className="operation-flow-nav" aria-label="戻る・次の操作"><Link href="/admin" prefetch={false}>営業ホーム</Link>{mode!=="list"&&<Link href="/admin/tables" prefetch={false}>卓一覧</Link>}{session&&mode!=="session"&&<Link href={sessionHref} prefetch={false}>この卓へ戻る</Link>}</nav>
 {!prisma&&<p role="alert">データベースに接続できません。最新の卓を確認してから操作してください。</p>}
 {params.error&&<p className="game-warning" role="alert">操作を保存できませんでした。最新の卓・席・結果を確認してください。</p>}
 {params.notice==="ended"&&<p role="status">卓を終了し、全員を待機中へ戻しました。</p>}
 {mode==="list"&&<>
 <nav className="table-state-filter" aria-label="卓の状態で絞り込む">{[["all","すべての営業卓",active.length],["available","空き卓",active.length-free.length],["free","フリー",free.length]].map(([key,label,count])=><Link prefetch={false} href={"/admin/tables"+(key==="all"?"":"?state="+key)} aria-current={state===key?"page":undefined} key={key}><span>{label}</span><strong>{prisma?count:"—"}<small>卓</small></strong></Link>)}</nav>
 <div className="table-card-grid">{filtered.map(t=><article className="panel table-operation-card" id={"table-"+t.id} key={t.id}><h2>{t.name}</h2><p>{t.sessions.length?"フリー・対局中":"空き卓"}</p>{t.sessions[0]?<><p>{t.sessions[0].seats.map(s=>participantName(s.visit.customer)).join(" ／ ")}</p><Link className="button button-primary" prefetch={false} href={"/admin/tables/session/"+t.sessions[0].id}>この卓を操作</Link></>:<Link className="button button-primary" prefetch={false} href={"/admin/tables/start/"+t.id}>メンバーを選んで開始</Link>}</article>)}</div>
 {filtered.length===0&&<p className="table-empty-state">該当する営業卓はありません。</p>}
 <nav className="operation-flow-nav"><Link href="/admin/visits" prefetch={false}>来店中・待機中を確認</Link><Link href="/admin/tables/history" prefetch={false}>過去の卓・半荘履歴</Link>{canManage&&<Link href="/admin/tables/settings" prefetch={false}>卓の設定</Link>}</nav>
 </>}
 {mode==="start"&&selected&&<section className="panel business-panel">{session?<><p>この卓は開始済みです。現在の状態を確認してください。</p><Link href={sessionHref} prefetch={false}>この卓を操作</Link></>:<><p>待機中の4人を選び、座席を決めてください。</p>{data.waitingVisits.length<4&&<p><Link href="/admin/reception" prefetch={false}>あと{4-data.waitingVisits.length}人を受付する →</Link></p>}<StartTableForm tableId={selected.id} waitingVisits={data.waitingVisits.map(v=>({...v,checkedInAt:v.checkedInAt.toISOString()}))}/></>}</section>}
 {mode==="session"&&session&&<section className="panel business-panel"><div className="physical-seat-grid">{[1,2,3,4].map(position=><div className="physical-seat" key={position}><span>座席 {position}</span><strong>{seats.find(s=>s.position===position)?participantName(seats.find(s=>s.position===position)!.visit.customer):"席情報を確認してください"}</strong></div>)}</div><p>{session._count.games}本の結果を保存済み</p><nav className="guided-entry"><Link href={"/admin/tables/"+session.id+"/games/new"} prefetch={false}><strong>半荘結果を入力</strong><span>順位だけでも保存できます</span></Link><Link href={sessionHref+"/change"} prefetch={false}><strong>メンバー交代・席替え</strong></Link><Link href={"/admin/tables/"+session.id+"/games"} prefetch={false}><strong>半荘履歴</strong></Link><Link href={sessionHref+"/end"} prefetch={false}><strong>この卓を終了する</strong></Link></nav></section>}
 {mode==="change"&&session&&<section className="panel business-panel"><MemberChangeForm key={seatingToken(seats)+"-"+session._count.games} sessionId={session.id} requestKey={randomUUID()} seatingToken={seatingToken(seats)} expectedSequence={session._count.games+1} seats={seats.map(s=>({position:s.position,name:participantName(s.visit.customer)}))} waitingVisits={data.waitingVisits}/></section>}
 {mode==="end"&&session&&<section className="panel business-panel"><p>最後の半荘結果を保存したことを確認してください。終了すると全員が待機へ戻ります。</p><EndTableForm sessionId={session.id}/><Link href="/admin/visits" prefetch={false}>来店中・退店へ</Link></section>}
 {mode==="history"&&<section className="panel business-panel"><h2>最近の卓利用</h2>{!data.recentSessions.length&&<p>卓の履歴はありません。</p>}<ul>{data.recentSessions.map(s=><li key={s.id}><Link href={"/admin/tables/"+s.id+"/games"} prefetch={false}>{s.mahjongTable.name} · {s.status==="ACTIVE"?"稼働中":"終了"} · {s._count.games}半荘 · {formatVisitDateTime(s.startedAt,staff.storeTimezone)}</Link></li>)}</ul></section>}
 {mode==="settings"&&<><section className="panel business-panel"><h2>卓を追加</h2><CreateTableForm/></section>{data.tables.map(t=><section className="panel business-panel" key={t.id}><h2>{t.name}{!t.isActive&&"（無効）"}</h2><TableMasterForm table={t}/>{t.isActive&&<DeactivateTableForm tableId={t.id}/>}</section>)}</>}
 </div>;
}
