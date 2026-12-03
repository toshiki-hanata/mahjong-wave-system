import { VisitDetail } from "@/features/visits/visit-detail";
export default async function Page({params}:{params:Promise<{visitId:string}>}){const {visitId}=await params;return <VisitDetail id={visitId} complete/>;}
