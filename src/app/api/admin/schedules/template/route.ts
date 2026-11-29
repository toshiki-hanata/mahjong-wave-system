import { NextResponse,type NextRequest } from "next/server";
import { getCurrentStaff } from "@/lib/auth/current-staff";
import { reserveStaffAction } from "@/lib/auth/staff-action-quota";
import { prisma } from "@/lib/prisma";
import { isSameOriginMutation } from "@/lib/security/mutation-origin";
import { logSecurityEvent } from "@/lib/security/security-log";
import { businessDayLabel } from "@/features/business-days/business-day-service";
import { schedulesEnabled,readSchedules } from "@/features/staff-schedules/service";
import { CSV_HEADERS } from "@/features/staff-schedules/policy";
import { encodeCsv } from "@/features/daily-reports/csv";
export const dynamic="force-dynamic";
const headers={"Cache-Control":"private, no-store, max-age=0",Pragma:"no-cache",Vary:"Cookie","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"};
const deny=(status:number)=>NextResponse.json({message:"シフトCSVの出力権限を確認してください。"},{status,headers});
export async function GET(request:NextRequest){
 if(!schedulesEnabled())return deny(404);const origin=request.headers.get("origin");if(request.headers.get("sec-fetch-site")==="cross-site"||origin&&!isSameOriginMutation(origin,request.nextUrl.origin,process.env.APP_ORIGIN))return deny(403);
 try{const staff=await getCurrentStaff();if(!staff)return deny(401);if(staff.role!=="OWNER"&&staff.role!=="MANAGER")return deny(403);if(!prisma)return deny(503);if(!await reserveStaffAction(prisma,staff))return deny(429);
 const date=businessDayLabel(new Date(),staff.storeTimezone),data=await readSchedules(prisma,{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion},date.slice(0,7)),csv=encodeCsv([CSV_HEADERS,...data.staff.map(s=>["",s.id,s.name,"","","1"])]);
 return new NextResponse(csv,{headers:{...headers,"Content-Type":"text/csv; charset=utf-8","Content-Disposition":'attachment; filename="mahjong-wave-shift-template.csv"'}});
 }catch{logSecurityEvent("REQUEST_ERROR","error");return deny(503);}
}
