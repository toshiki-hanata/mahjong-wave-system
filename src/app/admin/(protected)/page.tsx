import { redirect } from "next/navigation";
import { PointReviewAlert } from "@/features/points/rewards-panels";
import { OperationalDashboard } from "@/features/dashboard/operational-dashboard";
import { getDashboardData } from "@/features/dashboard/get-dashboard-data";
import { requireStaff } from "@/lib/auth/current-staff";
import { prisma } from "@/lib/prisma";
import { hasRankingParticipants } from "@/features/rankings/ranking-queries";

export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const staff = await requireStaff();
  const [data, showRankings] = await Promise.all([getDashboardData(prisma, staff.storeId), hasRankingParticipants(prisma, staff.storeId)]);
  if (data && !data.currentDay && !error) redirect("/admin/business-days/start");
  return <>{error === "action-rate-limited" && <p className="business-warning" role="alert">操作が続いているため停止しました。1分ほど待ち、最新の記録を確認してください。</p>}{error === "invalid-origin" && <p className="business-warning" role="alert">操作元を確認できません。正しいアドレスから画面を開き直してください。</p>}<PointReviewAlert database={prisma} actor={{storeId:staff.storeId,staffId:staff.id,sessionVersion:staff.sessionVersion}} role={staff.role}/><OperationalDashboard data={data} staffName={staff.name} timezone={staff.storeTimezone} showRankings={showRankings} /></>;
}
