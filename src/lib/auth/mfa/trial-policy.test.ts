import { describe,it,expect } from "vitest";
import { requiresStaffMfa,isStaffMfaRole,trialStaffMfaOptional } from "./policy";
const trial={TRIAL_SKIP_STAFF_MFA:"true",VERCEL:"1",VERCEL_ENV:"preview",MAHJONG_TRIAL_PROJECT_ID:"prj_k3qh0klb1MnyHWVUhy9JApAjy2dG",APP_ORIGIN:"https://mahjong-wave-trial.vercel.app",DATABASE_ENVIRONMENT:"preview",APP_DATABASE_ROLE:"wave_trial_app_123456abcdef"};
describe("reversible MFA requirement confined to the approved trial",()=>{
 it("relaxes only the requirement while keeping both administrator roles eligible for MFA",()=>{expect(trialStaffMfaOptional(trial)).toBe(true);for(const role of["OWNER","MANAGER"]as const){expect(requiresStaffMfa(role,trial)).toBe(false);expect(isStaffMfaRole(role)).toBe(true);}expect(requiresStaffMfa("STAFF",trial)).toBe(false);});
 it.each([{TRIAL_SKIP_STAFF_MFA:"false"},{TRIAL_SKIP_STAFF_MFA:undefined},{VERCEL:""},{VERCEL_ENV:"production"},{VERCEL_ENV:"development"},{MAHJONG_TRIAL_PROJECT_ID:"another-project"},{APP_ORIGIN:"https://production.example.com"},{DATABASE_ENVIRONMENT:"production"},{APP_DATABASE_ROLE:"database_owner"}])("requires MFA when trial conditions are not all satisfied %#",change=>{expect(requiresStaffMfa("OWNER",{...trial,...change})).toBe(true);expect(requiresStaffMfa("MANAGER",{...trial,...change})).toBe(true);});
 it("restores the default requirement by removing the switch",()=>{expect(requiresStaffMfa("OWNER",{})).toBe(true);expect(requiresStaffMfa("MANAGER",{})).toBe(true);});
});
