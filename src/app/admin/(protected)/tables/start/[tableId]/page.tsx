import { TableWorkspace } from "@/features/tables/table-workspace";
export default async function Page({params}:{params:Promise<{tableId:string}>}){const value=await params;return <TableWorkspace mode="start" target={value.tableId}/>;}
