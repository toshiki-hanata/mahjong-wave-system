"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/current-staff";
import { requireStaffActionPermit } from "@/lib/auth/staff-action-permit";
import { prisma } from "@/lib/prisma";
import { logSecurityEvent } from "@/lib/security/security-log";
import {
  createParticipationStaff,
  deactivateParticipationStaff,
  linkStaffCustomer,
  StaffSetupError,
  staffModesEnabled,
} from "@/features/staff-participation/staff-setup-service";

type StaffSetupState = { message?: string };
const requestKey = z.uuid();
const reason = z.string().trim().min(1).max(300);
const createInput = z.object({
  name: z.string().trim().min(1).max(80),
  requestKey,
  reason,
  differentPersonConfirmed: z.boolean(),
});
const linkInput = z.object({
  staffId: z.string().min(1).max(200),
  customerCode: z.string().trim().max(80),
  newCustomer: z.boolean(),
  expectedRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  requestKey,
  confirmed: z.boolean(),
  reason,
}).refine((value) => value.newCustomer || value.customerCode.length > 0);
const deactivateInput = z.object({
  staffId: z.string().min(1).max(200),
  requestKey,
  confirmed: z.literal(true),
  reason,
});

function failure(error: unknown): StaffSetupState {
  if (error instanceof StaffSetupError) return { message: error.message };
  logSecurityEvent("REQUEST_ERROR", "error");
  return { message: "保存を確認できませんでした。スタッフと会員の最新の状態を確認して、同じ内容で再度保存してください。" };
}

export async function createParticipationStaffAction(_previous: StaffSetupState, formData: FormData): Promise<StaffSetupState> {
  const actor = await requireRole(["OWNER"]);
  if (!staffModesEnabled() || !prisma) return { message: "スタッフ登録・私用会員の設定は準備中です。" };
  const parsed = createInput.safeParse({
    name: formData.get("name"),
    requestKey: formData.get("requestKey"),
    reason: formData.get("reason"),
    differentPersonConfirmed: formData.get("differentPersonConfirmed") === "on",
  });
  if (!parsed.success) return { message: "スタッフ名を80文字以内で入力してください。保存できない場合は画面を更新してお試しください。" };
  await requireStaffActionPermit(actor);
  try {
    await createParticipationStaff(prisma, parsed.data, { storeId: actor.storeId, staffId: actor.id, sessionVersion: actor.sessionVersion });
  } catch (error) { return failure(error); }
  revalidatePath("/admin", "layout");
  redirect("/admin/staff-games/setup?notice=staff-created&changed=" + randomUUID());
}

export async function linkStaffCustomerAction(_previous: StaffSetupState, formData: FormData): Promise<StaffSetupState> {
  const actor = await requireRole(["OWNER", "MANAGER"]);
  if (!staffModesEnabled() || !prisma) return { message: "スタッフ登録・私用会員の設定は準備中です。" };
  const revision = formData.get("expectedRevision");
  const parsed = linkInput.safeParse({
    staffId: formData.get("staffId"),
    customerCode: formData.get("customerCode") ?? "",
    newCustomer: formData.get("customerMode") === "new",
    expectedRevision: typeof revision === "string" && /^\d{1,16}$/.test(revision) ? Number(revision) : Number.NaN,
    requestKey: formData.get("requestKey"),
    confirmed: formData.get("confirmed") === "on",
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { message: "会員番号・設定理由を確認してください。保存できない場合は画面を更新してお試しください。" };
  if (!parsed.data.confirmed) return { message: "本人と会員名簿を照合したことを確認して、チェックを付けてください。" };
  await requireStaffActionPermit(actor);
  try {
    await linkStaffCustomer(prisma, parsed.data, { storeId: actor.storeId, staffId: actor.id, sessionVersion: actor.sessionVersion });
  } catch (error) { return failure(error); }
  revalidatePath("/admin", "layout");
  redirect("/admin/staff-games/setup?notice=customer-linked&changed=" + randomUUID());
}

export async function deactivateParticipationStaffAction(_previous: StaffSetupState, formData: FormData): Promise<StaffSetupState> {
  const actor = await requireRole(["OWNER"]);
  if (!staffModesEnabled() || !prisma) return { message: "スタッフ登録・私用会員の設定は準備中です。" };
  const parsed = deactivateInput.safeParse({
    staffId: formData.get("staffId"),
    requestKey: formData.get("requestKey"),
    confirmed: formData.get("confirmed") === "on",
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { message: "無効にするスタッフを確認し、確認チェックと理由を入力してください。" };
  await requireStaffActionPermit(actor);
  try {
    await deactivateParticipationStaff(prisma, parsed.data, { storeId: actor.storeId, staffId: actor.id, sessionVersion: actor.sessionVersion });
  } catch (error) { return failure(error); }
  revalidatePath("/admin", "layout");
  redirect("/admin/staff-games/setup?notice=deactivated&changed=" + randomUUID());
}
