import { VisitWorkspace, type VisitsPageProps } from "@/features/visits/visit-workspace";
export default function Page(props: VisitsPageProps) { return <VisitWorkspace {...props} mode="search" />; }
