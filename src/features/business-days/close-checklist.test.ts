import { describe, expect, it, vi } from "vitest";
import { getCloseChecklist } from "./close-checklist";
describe("closing checklist sends staff straight to the remaining task", () => {
 it("links active sessions and waiting visits to their own operation screen", async () => {
  const tables=vi.fn().mockResolvedValue([{id:"session-owned",mahjongTableId:"master-owned",mahjongTable:{name:"架空卓"}}]);
  const visits=vi.fn().mockResolvedValue([
   {id:"visit-waiting",status:"WAITING",customer:{internalName:"架空客",customerCode:"W1",participantStaffId:null},tableSeats:[]},
   {id:"visit-playing",status:"PLAYING",customer:{internalName:"架空客2",customerCode:"W2",participantStaffId:null},tableSeats:[{tableSession:{id:"session-owned",mahjongTableId:"master-owned",mahjongTable:{name:"架空卓"}}}]},
   {id:"visit-unseated",status:"PLAYING",customer:{internalName:"架空客3",customerCode:"W3",participantStaffId:null},tableSeats:[]},
  ]);
  const result=await getCloseChecklist({tableSession:{findMany:tables},visit:{findMany:visits}} as unknown as Parameters<typeof getCloseChecklist>[0],"store-owned");
  expect(result.tables[0].href).toBe("/admin/tables/session/session-owned");
  expect(result.visits.map(v=>v.href)).toEqual(["/admin/visits/visit-waiting","/admin/tables/session/session-owned","/admin/tables"]);
  expect(tables).toHaveBeenCalledWith(expect.objectContaining({where:{storeId:"store-owned",status:"ACTIVE"}}));
  expect(visits).toHaveBeenCalledWith(expect.objectContaining({where:{storeId:"store-owned",status:{in:["WAITING","PLAYING"]}},select:expect.objectContaining({tableSeats:expect.objectContaining({where:{storeId:"store-owned",removedAt:null,tableSession:{is:{storeId:"store-owned",status:"ACTIVE"}}}})})}));
 });
});
