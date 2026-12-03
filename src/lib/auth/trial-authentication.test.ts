import { beforeEach,afterEach,describe,it,expect,vi } from "vitest";
const m=vi.hoisted(()=>({read:vi.fn(),staff:vi.fn(),profile:vi.fn()}));
vi.mock("./session",()=>({readAdminSession:m.read}));
vi.mock("@/lib/prisma",()=>({prisma:{staff:{findFirst:m.staff},staffMfa:{findFirst:m.profile}}}));
vi.mock("@/lib/security/database-role",()=>({assertRuntimeDatabaseRole:vi.fn(async()=>undefined)}));
vi.mock("@/lib/security/security-log",()=>({logSecurityEvent:vi.fn()}));
import { getCurrentStaff } from "./current-staff";
const trial={TRIAL_SKIP_STAFF_MFA:"true",VERCEL:"1",VERCEL_ENV:"preview",VERCEL_PROJECT_ID:"prj_k3qh0klb1MnyHWVUhy9JApAjy2dG",MAHJONG_TRIAL_PROJECT_ID:"prj_k3qh0klb1MnyHWVUhy9JApAjy2dG",APP_ORIGIN:"https://mahjong-wave-trial.vercel.app",DATABASE_ENVIRONMENT:"preview",APP_DATABASE_ROLE:"wave_trial_app_123456abcdef"};
beforeEach(()=>{vi.resetAllMocks();for(const[k,v]of Object.entries(trial))vi.stubEnv(k,v);m.read.mockResolvedValue({staffId:"s",storeId:"store",role:"OWNER",sessionVersion:0,issuedAt:Date.now(),lastActiveAt:Date.now()});m.staff.mockResolvedValue({id:"s",storeId:"store",role:"OWNER",name:"架空OWNER",isActive:true,loginEnabled:true,sessionVersion:0,store:{isActive:true,name:"架空店舗",timezone:"Asia/Tokyo"}});m.profile.mockResolvedValue(null);});
afterEach(()=>vi.unstubAllEnvs());
describe("trial sessions and re-enabling MFA",()=>{
 it("accepts a password-authenticated session only during the scoped trial, then rejects the same session on re-enable",async()=>{expect(await getCurrentStaff()).not.toBeNull();expect(m.profile).not.toHaveBeenCalled();vi.stubEnv("TRIAL_SKIP_STAFF_MFA","false");expect(await getCurrentStaff()).toBeNull();expect(m.profile).toHaveBeenCalledOnce();});
 it("keeps revoked accounts and stale session versions denied during the trial",async()=>{const row=await m.staff();m.staff.mockResolvedValue({...row,isActive:false});expect(await getCurrentStaff()).toBeNull();m.staff.mockResolvedValue({...row,sessionVersion:1});expect(await getCurrentStaff()).toBeNull();});
 it("rejects a participation-only staff session even while MFA is skipped",async()=>{const row=await m.staff();m.staff.mockResolvedValue({...row,loginEnabled:false});expect(await getCurrentStaff()).toBeNull();expect(m.profile).not.toHaveBeenCalled();});
 it("still rejects role changes, inactive stores and expired cookies",async()=>{const row=await m.staff();m.staff.mockResolvedValue({...row,role:"STAFF"});expect(await getCurrentStaff()).toBeNull();m.staff.mockResolvedValue({...row,store:{...row.store,isActive:false}});expect(await getCurrentStaff()).toBeNull();m.staff.mockResolvedValue(row);const session=await m.read();m.read.mockResolvedValue({...session,issuedAt:Date.now()-9*3600000,lastActiveAt:Date.now()-9*3600000});expect(await getCurrentStaff()).toBeNull();});
});
