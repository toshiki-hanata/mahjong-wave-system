import { describe,it,expect,vi,afterEach } from "vitest";
import { CSV_HEADERS,parseScheduleCsv,planTimes,ScheduleError } from "./policy";
import { encodeCsv } from "@/features/daily-reports/csv";
import { signPreview,readPreview } from "./preview-token";
const row={businessDate:"2026-11-29",staffId:"staff-a",staffName:"架空,スタッフ",startedAtLocal:"2026-11-29T20:00",endedAtLocal:"2026-11-30T02:00",autoJoin:true};
const csv=(r:unknown[][])=>encodeCsv([CSV_HEADERS,...r as string[][]]);
describe("schedule CSV and time policy",()=>{
 it("reads BOM, quoted names, overnight times, CRLF and explicit auto-join",()=>{const r=parseScheduleCsv(csv([[row.businessDate,row.staffId,row.staffName,row.startedAtLocal,row.endedAtLocal,1]]));expect(r.errors).toEqual([]);expect(r.rows).toEqual([row]);expect(+planTimes(row,"Asia/Tokyo").endedAt-+planTimes(row,"Asia/Tokyo").startedAt).toBe(6*3600000);});
 it("rejects guessed columns and wage columns",()=>{expect(parseScheduleCsv("営業日,時給\n2026-11-29,1000").errors).not.toEqual([]);});
 it("rejects malformed CSV quotes",()=>{expect(parseScheduleCsv(CSV_HEADERS.join(",")+'\n"bad').errors).not.toEqual([]);expect(parseScheduleCsv(CSV_HEADERS.join(",")+'\n"bad"x,,,,,').errors).not.toEqual([]);});
 it("rejects nonexistent dates, missing IDs and invalid auto flags",()=>{for(const values of [["2026-02-30","a","x",row.startedAtLocal,row.endedAtLocal,"1"],[row.businessDate,"","x",row.startedAtLocal,row.endedAtLocal,"1"],[row.businessDate,"a","x",row.startedAtLocal,row.endedAtLocal,"yes"]])expect(parseScheduleCsv(csv([values])).errors).not.toEqual([]);});
 it("limits file bytes and row count without partial success",()=>{expect(parseScheduleCsv("x".repeat(262145)).errors).not.toEqual([]);expect(parseScheduleCsv(csv(Array.from({length:501},()=>[row.businessDate,row.staffId,"",row.startedAtLocal,row.endedAtLocal,1]))).errors).not.toEqual([]);});
 it("rejects reverse, excessive or incorrectly assigned times",()=>{for(const change of [{endedAtLocal:row.startedAtLocal},{endedAtLocal:"2026-12-01T02:00"},{startedAtLocal:"2026-11-28T20:00"}])expect(()=>planTimes({...row,...change},"Asia/Tokyo")).toThrow(ScheduleError);});
 it("allows next-calendar-day start belonging to the prior business day",()=>{expect(()=>planTimes({...row,startedAtLocal:"2026-11-30T00:00"},"Asia/Tokyo")).not.toThrow();});
});
describe("CSV confirmation token",()=>{
 afterEach(()=>vi.unstubAllEnvs());
 const actor={storeId:"store-a",staffId:"owner-a",sessionVersion:0};
 it("binds preview content to the exact actor, store and session version",()=>{vi.stubEnv("SESSION_SECRET","s".repeat(40));const token=signPreview([row],actor);expect(readPreview(token,actor).rows).toEqual([row]);for(const change of [{storeId:"other"},{staffId:"other"},{sessionVersion:1}])expect(()=>readPreview(token,{...actor,...change})).toThrow(ScheduleError);});
 it("rejects payload tampering and expiration",()=>{vi.stubEnv("SESSION_SECRET","s".repeat(40));const token=signPreview([row],actor),parts=token.split(".");expect(()=>readPreview(Buffer.from("{}").toString("base64url")+"."+parts[1],actor)).toThrow(ScheduleError);const now=Date.now();vi.spyOn(Date,"now").mockReturnValue(now+600001);expect(()=>readPreview(token,actor)).toThrow(ScheduleError);vi.restoreAllMocks();});
 it("requires configured private signing material",()=>{vi.stubEnv("SESSION_SECRET","");expect(()=>signPreview([row],actor)).toThrow(ScheduleError);});
});
