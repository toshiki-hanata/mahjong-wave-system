import { beforeEach, describe, expect, it, vi } from "vitest";

const boundary = vi.hoisted(() => ({
  signedIn: true,
  role: "STAFF" as "OWNER" | "MANAGER" | "STAFF",
  unauthenticated: new Error("AUTHENTICATION_REQUIRED"),
  forbidden: new Error("ROLE_FORBIDDEN"),
  databaseAccess: vi.fn(() => { throw new Error("UNEXPECTED_DATABASE_ACCESS"); }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: new Proxy({}, { get() { return boundary.databaseAccess(); } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(() => { throw new Error("UNEXPECTED_REDIRECT"); }) }));
vi.mock("@/lib/auth/current-staff", () => {
  async function requireStaff() {
    if (!boundary.signedIn) throw boundary.unauthenticated;
    return { id: "staff-a", storeId: "store-a", role: boundary.role };
  }
  return {
    requireStaff,
    requireRole: async (roles: readonly string[]) => {
      const staff = await requireStaff();
      if (!roles.includes(staff.role)) throw boundary.forbidden;
      return staff;
    },
  };
});

import { openBusinessDayAction, closeBusinessDayAction, updateBusinessDayTimesAction, updateFreeGamePriceAction } from "@/app/admin/(protected)/business-days/actions";
import { createTableAction, updateTableAction, deactivateTableAction, startTableSessionAction, endTableSessionAction, changeTableMembersAction } from "@/app/admin/(protected)/tables/actions";
import { createGameAction, correctGameAction, createStoreRuleAction } from "@/app/admin/(protected)/games/actions";
import { quickReceptionAction, checkInVisitAction, checkOutVisitAction } from "@/app/admin/(protected)/visits/actions";
import { checkInStaffParticipantAction } from "@/app/admin/(protected)/staff-games/actions";

import { saveScheduleAction, cancelScheduleAction, previewScheduleCsvAction, importScheduleCsvAction } from "@/app/admin/(protected)/schedules/actions";
const allActions = [
  ["schedule save",saveScheduleAction],["schedule cancel",cancelScheduleAction],["schedule CSV preview",previewScheduleCsvAction],["schedule CSV import",importScheduleCsvAction],
  ["staff participation", checkInStaffParticipantAction],
  ["open business", openBusinessDayAction], ["close business", closeBusinessDayAction],
  ["edit business times", updateBusinessDayTimesAction], ["change price", updateFreeGamePriceAction],
  ["create table", createTableAction], ["edit table", updateTableAction], ["deactivate table", deactivateTableAction],
  ["start table", startTableSessionAction], ["end table", endTableSessionAction], ["change members", changeTableMembersAction],
  ["save game", createGameAction], ["correct game", correctGameAction], ["edit rules", createStoreRuleAction],
  ["register and check in", quickReceptionAction], ["check in", checkInVisitAction], ["check out", checkOutVisitAction],
] as const;
const privilegedActions = [
  ["schedule save",saveScheduleAction],["schedule cancel",cancelScheduleAction],["schedule CSV preview",previewScheduleCsvAction],["schedule CSV import",importScheduleCsvAction],
  ["edit business times", updateBusinessDayTimesAction], ["change price", updateFreeGamePriceAction],
  ["create table", createTableAction], ["edit table", updateTableAction], ["deactivate table", deactivateTableAction],
  ["correct game", correctGameAction], ["edit rules", createStoreRuleAction],
] as const;

function forgedForm() {
  const form = new FormData();
  form.set("role", "OWNER");
  form.set("storeId", "other-store");
  form.set("staffId", "other-owner");
  form.set("confirmed", "on");
  return form;
}

beforeEach(() => {
  boundary.signedIn = true;
  boundary.role = "STAFF";
  boundary.databaseAccess.mockClear();
});

describe("Server Action authorization boundaries", () => {
  it.each(allActions)("rejects unauthenticated direct calls to %s before accessing data", async (_name, action) => {
    boundary.signedIn = false;
    await expect(action({}, forgedForm())).rejects.toBe(boundary.unauthenticated);
    expect(boundary.databaseAccess).not.toHaveBeenCalled();
  });
  it.each(privilegedActions)("rejects staff forging OWNER fields for %s before accessing data", async (_name, action) => {
    await expect(action({}, forgedForm())).rejects.toBe(boundary.forbidden);
    expect(boundary.databaseAccess).not.toHaveBeenCalled();
  });
});

import { createCustomerAction, updateCustomerAction, deactivateCustomerAction } from "@/app/admin/(protected)/customers/actions";
import { previewRosterAction } from "@/app/admin/(protected)/customers/reconcile/actions";
import { adjustPointsAction, reversePointsAction } from "@/app/admin/(protected)/customers/[id]/points/actions";
import { issuePairingAction, confirmStaffPairingAction, cancelPairingAction } from "@/app/admin/(protected)/customers/[id]/link/actions";
import { revokeStaffSessionsAction } from "@/app/admin/(protected)/staff-sessions/actions";
import { updateRankingSettingsAction } from "@/app/admin/(protected)/rankings/actions";

const extraActions = [
  ["create customer", () => createCustomerAction({}, forgedForm())],
  ["edit customer", () => updateCustomerAction("other-customer", {}, forgedForm())],
  ["deactivate customer", () => deactivateCustomerAction(forgedForm())],
  ["preview roster", () => previewRosterAction({}, forgedForm())],
  ["adjust points", () => adjustPointsAction("other-customer", {}, forgedForm())],
  ["reverse points", () => reversePointsAction("other-customer", {}, forgedForm())],
  ["issue pairing", () => issuePairingAction("other-customer", {}, forgedForm())],
  ["confirm staff pairing", () => confirmStaffPairingAction("other-customer", {}, forgedForm())],
  ["cancel pairing", () => cancelPairingAction("other-customer", {}, forgedForm())],
  ["revoke staff sessions", () => revokeStaffSessionsAction(forgedForm())],
  ["ranking settings", () => updateRankingSettingsAction(forgedForm())],
] as const;
describe("remaining protected Server Action boundaries", () => {
  it.each(extraActions)("rejects direct anonymous %s", async (_name, invoke) => {
    boundary.signedIn = false; await expect(invoke()).rejects.toBe(boundary.unauthenticated);
    expect(boundary.databaseAccess).not.toHaveBeenCalled();
  });
  it.each(extraActions.filter(([name]) => ["deactivate customer", "adjust points", "reverse points", "revoke staff sessions", "ranking settings"].includes(name)))("rejects STAFF privilege escalation in %s", async (_name, invoke) => {
    await expect(invoke()).rejects.toBe(boundary.forbidden); expect(boundary.databaseAccess).not.toHaveBeenCalled();
  });
});
