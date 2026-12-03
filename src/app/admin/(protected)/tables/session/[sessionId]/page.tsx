import { TableWorkspace } from "@/features/tables/table-workspace";
export default async function Page({params}:{params:Promise<{sessionId:string}>}){const value=await params;return <TableWorkspace mode="session" target={value.sessionId}/>;}
