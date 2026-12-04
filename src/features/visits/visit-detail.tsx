import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { visitOperationRoles } from "./visit-permissions";
import { CheckOutButton } from "./visit-action-buttons";
import { participantName } from "@/features/staff-participation/participant-policy";
import { StaffCheckoutNotice } from "@/features/points/rewards-panels";
export async function VisitDetail({id,complete=false}:{id:string;complete?:boolean}){
 const staff=await requireRole(visitOperationRoles);
 if(!prisma)return <div className="page-content"><h1>来店を確認できません</h1><p role="alert">接続を確認してください。</p><Link href="/admin/visits">来店中へ戻る</Link></div>;
 const visit=await prisma.visit.findFirst({where:{id,storeId:staff.storeId},select:{id:true,status:true,checkedInAt:true,customer:{select:{internalName:true,customerCode:true,participantStaffId:true}}}});
 if(!visit)notFound();
 if(complete&&visit.status!=="CHECKED_OUT")redirect("/admin/visits/"+encodeURIComponent(visit.id));
 return <div className="page-content"><header className="business-heading"><h1>{complete?(visit.customer.participantStaffId?"スタッフの参加を終了しました":"退店が完了しました"):"退店・参加終了"}</h1></header><nav className="operation-flow-nav"><Link href="/admin" prefetch={false}>営業ホーム</Link><Link href="/admin/visits" prefetch={false}>来店中へ戻る</Link></nav><section className="panel business-panel"><h2>{participantName(visit.customer)}</h2><p>受付 {visit.checkedInAt.toLocaleString("ja-JP",{timeZone:staff.storeTimezone})}</p>
 {complete?<>{process.env.CHECKOUT_POINTS_ENABLED==="true"?<StaffCheckoutNotice database={prisma} actor={{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion}} visitId={visit.id}/>:<p>ご来店ありがとうございました。</p>}</>:visit.status==="WAITING"?<><p>この方の退店・参加終了を確定してください。</p><CheckOutButton visitId={visit.id} label={visit.customer.participantStaffId?"参加終了を確定する":"退店を確定する"}/></>:visit.status==="PLAYING"?<><p>対局中です。先に卓から外して待機へ戻してください。</p><Link className="button button-primary" href="/admin/tables" prefetch={false}>卓を確認する</Link></>:<p>この来店は退店済みです。</p>}</section></div>;
}
