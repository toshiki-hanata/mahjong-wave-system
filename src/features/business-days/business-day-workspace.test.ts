import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
const fixture=vi.hoisted(()=>({query:vi.fn(),staff:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{}}));
vi.mock("@/lib/auth/current-staff",()=>({requireStaff:fixture.staff,requireRole:fixture.staff}));
vi.mock("./business-day-queries",()=>({getBusinessDayPageData:fixture.query}));
vi.mock("./business-day-controls",()=>({OpenBusinessDayForm:()=>"OPEN_CONTROL",CloseBusinessDayForm:()=>"CLOSE_CONTROL",FreeGamePriceForm:()=>null,BusinessDayTimeForm:()=>null}));
vi.mock("next/navigation",()=>({redirect:(path:string)=>{throw Error("REDIRECT:"+path);}}));
import { BusinessDayWorkspace } from "./business-day-workspace";
const closed={days:[],openVisits:0,activeTables:0,nextPriceYen:2500,closeTasks:{tables:[],visits:[]}};
beforeEach(()=>{vi.clearAllMocks();fixture.staff.mockResolvedValue({storeId:"store-owned",role:"OWNER"});fixture.query.mockResolvedValue(closed);});
describe("business start and return destinations stay understandable",()=>{
 it("does not offer a home link that leads back to the same opening screen",async()=>{const html=renderToStaticMarkup(await BusinessDayWorkspace({mode:"start"}));expect(html).toContain("OPEN_CONTROL");expect(html).not.toContain('href="/admin"');expect(html).not.toContain("CLOSE_CONTROL");expect(fixture.query).toHaveBeenCalledWith({},"store-owned",true);});
 it("returns from closed-store history directly to opening",async()=>{const html=renderToStaticMarkup(await BusinessDayWorkspace({mode:"history"}));expect(html).toContain('href="/admin/business-days/start"');expect(html).toContain("営業開始へ戻る");expect(html).not.toContain('href="/admin"');});
 it("sends an already closed store to opening instead of showing a misleading end screen",async()=>{await expect(BusinessDayWorkspace({mode:"close"})).rejects.toThrow("REDIRECT:/admin/business-days/start");});
});
