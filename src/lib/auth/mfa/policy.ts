import type { Role } from "@prisma/client";
export const MFA_POLICY = Object.freeze({ challengeMs: 5 * 60000, failureWindowMs: 5 * 60000, maximumFailures: 5, maximumPending: 3 });
export function isStaffMfaRole(role:Role):boolean { return role === "OWNER" || role === "MANAGER"; }
export function trialStaffMfaOptional(env:Readonly<Record<string,string|undefined>>=process.env):boolean {
  return env.TRIAL_SKIP_STAFF_MFA === "true" && env.VERCEL === "1" && env.VERCEL_ENV === "preview"
    && env.VERCEL_PROJECT_ID === "prj_k3qh0klb1MnyHWVUhy9JApAjy2dG"
    && env.MAHJONG_TRIAL_PROJECT_ID === "prj_k3qh0klb1MnyHWVUhy9JApAjy2dG"
    && ["https://mahjong-wave-trial.vercel.app","https://mahjong-wave-trial-qrtest-20261120.vercel.app"].includes(env.APP_ORIGIN??"")
    && ["preview","test"].includes(env.DATABASE_ENVIRONMENT??"")
    && /^wave_(?:trial_app|qr_test)_[a-f0-9]{12}$/.test(env.APP_DATABASE_ROLE??"");
}
export function requiresStaffMfa(role:Role,env:Readonly<Record<string,string|undefined>>=process.env):boolean { return isStaffMfaRole(role) && !trialStaffMfaOptional(env); }
export function hasMfaStamp(session: { issuedAt?: number; mfaVerifiedAt?: number; mfaVersion?: number }): boolean {
  return Boolean(Number.isSafeInteger(session.issuedAt) && Number.isSafeInteger(session.mfaVersion) && session.mfaVersion! >= 0
    && Number.isSafeInteger(session.mfaVerifiedAt) && session.mfaVerifiedAt! > 0 && session.mfaVerifiedAt! <= session.issuedAt! + 30000
    && session.issuedAt! - session.mfaVerifiedAt! <= MFA_POLICY.challengeMs + 30000);
}
export function hasMfaProof(session: { issuedAt?: number; mfaVerifiedAt?: number; mfaVersion?: number }, profile: { enabledAt: Date | null; secretCiphertext: string | null; version: number } | null): boolean {
  return Boolean(profile?.enabledAt && profile.secretCiphertext && hasMfaStamp(session) && session.mfaVersion === profile.version);
}
