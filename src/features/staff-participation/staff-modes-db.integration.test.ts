import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, type Prisma } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { assertConfiguredDatabaseTest } from "@/test/assert-db-test-config";
import { businessDayLabel, openBusinessDay } from "@/features/business-days/business-day-service";
import { checkInVisit, checkOutVisit, DuplicateOpenVisitError } from "@/features/visits/visit-service";
import { saveSchedule } from "@/features/staff-schedules/service";
import { approveReceptionRequest, QrReceptionError } from "@/features/qr-reception/service";
import { createParticipationStaff, deactivateParticipationStaff, linkStaffCustomer, StaffSetupError } from "./staff-setup-service";
import { checkInStaffParticipant, StaffParticipantUnavailableError, StaffParticipationConflictError } from "./staff-participation-service";

const enabled = process.env.RUN_STAFF_MODES_DB_TESTS === "true";
const admin = new PrismaClient({ log: [], errorFormat: "minimal" });
const runtime = new PrismaClient({ datasourceUrl: process.env.DB_TEST_RUNTIME_URL, log: [], errorFormat: "minimal" });
const stores: string[] = [];
const reason = "架空店舗でスタッフの勤務参加と私用来店を確認";
type Actor = { storeId: string; staffId: string; sessionVersion: number };

async function fixture(linked = true) {
  const store = await admin.store.create({ data: { id: `staff-modes-${randomUUID()}`, name: "スタッフ来店区分検証の架空店舗", timezone: "Asia/Tokyo" } });
  stores.push(store.id);
  const accounts = await Promise.all((["OWNER", "MANAGER", "STAFF"] as const).map(role => admin.staff.create({ data: {
    storeId: store.id, role, name: `架空${role}`, loginId: randomUUID(), passwordHash: "unusable-test-fixture", loginEnabled: true,
  } })));
  const [owner, manager, staff] = accounts;
  const actor = (id: string): Actor => ({ storeId: store.id, staffId: id, sessionVersion: 0 });
  const ownerActor = actor(owner.id), managerActor = actor(manager.id), staffActor = actor(staff.id);
  const participantInput = { name: `架空参加者${randomUUID().slice(0, 8)}`, requestKey: randomUUID(), reason, differentPersonConfirmed: false };
  const registered = await createParticipationStaff(runtime, participantInput, ownerActor);
  const participant = await admin.staff.findUniqueOrThrow({ where: { id: registered.id } });
  const customer = await admin.customer.create({ data: { storeId: store.id, customerCode: `M-${randomUUID()}`, internalName: participant.name } });
  const generalCustomer = await admin.customer.create({ data: { storeId: store.id, customerCode: `G-${randomUUID()}`, internalName: "架空の一般客" } });
  if (linked) await linkStaffCustomer(runtime, { staffId: participant.id, customerCode: customer.customerCode, newCustomer: false, expectedRevision: 0, requestKey: randomUUID(), confirmed: true, reason }, ownerActor);
  return { store, owner, manager, staff, ownerActor, managerActor, staffActor, participant, participantInput, registered, customer, generalCustomer };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const join = (f: Fixture, mode: "WORK" | "CUSTOMER", requestKey = randomUUID()) => checkInStaffParticipant(runtime, { participantStaffId: f.participant.id, mode, requestKey }, f.ownerActor);
const linkInput = (f: Fixture, customerCode: string, expectedRevision = 1) => ({ staffId: f.participant.id, customerCode, newCustomer: false, expectedRevision, requestKey: randomUUID(), confirmed: true as const, reason });
const deactivateInput = (f: Fixture) => ({ staffId: f.participant.id, requestKey: randomUUID(), confirmed: true as const, reason });

describe.skipIf(!enabled)("staff participation modes with an isolated least-privilege runtime role", () => {
  beforeAll(async () => {
    if (process.env.QR_TEST_BRANCH_ID !== "br-sparkling-resonance-birm52b9"
      || process.env.STAFF_CUSTOMER_VISITS_ENABLED !== "true" || process.env.STAFF_SCHEDULES_ENABLED !== "true"
      || process.env.CHECKOUT_POINTS_ENABLED !== "true" || !process.env.DB_TEST_RUNTIME_URL) throw new Error("Explicit isolated staff-mode test configuration is required");
    const app = new URL(process.env.DATABASE_URL ?? ""), restricted = new URL(process.env.DB_TEST_RUNTIME_URL);
    const target = (url: URL) => `${url.protocol}//${url.hostname.replace("-pooler.", ".")}${url.pathname}/${url.searchParams.get("schema") ?? "public"}`;
    if (target(app) !== target(restricted) || app.username === restricted.username) throw new Error("Staff-mode tests require a separate runtime role on the same isolated database");
    await assertConfiguredDatabaseTest(admin);
  }, 30000);

  afterAll(async () => {
    try {
      if (stores.length) {
        await admin.staff.updateMany({ where: { storeId: { in: stores } }, data: { isActive: false, sessionVersion: { increment: 1 } } });
        await admin.store.updateMany({ where: { id: { in: stores } }, data: { isActive: false } });
      }
    } finally { await Promise.all([admin.$disconnect(), runtime.$disconnect()]); }
  }, 30000);

  it("creates only login-disabled STAFF for an owner, journals retries once and rejects other roles", async () => {
    const f = await fixture(false);
    expect(f.participant).toMatchObject({ storeId: f.store.id, name: f.participantInput.name, role: "STAFF", isActive: true, loginEnabled: false });
    expect(f.registered).not.toHaveProperty("loginId"); expect(f.registered).not.toHaveProperty("passwordHash");
    expect(await createParticipationStaff(runtime, f.participantInput, f.ownerActor)).toEqual({ id: f.participant.id, replayed: true });
    expect(await admin.staff.count({ where: { storeId: f.store.id, loginEnabled: false } })).toBe(1);
    expect(await admin.staffSetupRequest.count({ where: { storeId: f.store.id, operation: "CREATE_PARTICIPANT" } })).toBe(1);
    for (const actor of [f.managerActor, f.staffActor]) await expect(createParticipationStaff(runtime, { ...f.participantInput, name: "権限のない追加", requestKey: randomUUID() }, actor)).rejects.toBeInstanceOf(StaffSetupError);
    await expect(createParticipationStaff(runtime, { ...f.participantInput, name: "内容を変えた再送" }, f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
  }, 90000);

  it("lets a manager explicitly link an existing customer without rewriting older visits", async () => {
    const f = await fixture(false);
    const historical = await admin.visit.create({ data: { storeId: f.store.id, customerId: f.customer.id, status: "CHECKED_OUT", checkedInAt: new Date("2026-10-01T01:00:00Z"), checkedOutAt: new Date("2026-10-01T02:00:00Z") } });
    await linkStaffCustomer(runtime, linkInput(f, f.customer.customerCode, 0), f.managerActor);
    expect(await admin.staffCustomerLink.findUniqueOrThrow({ where: { storeId_staffId: { storeId: f.store.id, staffId: f.participant.id } } })).toMatchObject({ customerId: f.customer.id, revision: 1 });
    expect(await admin.visit.findUniqueOrThrow({ where: { id: historical.id } })).toEqual(historical);
    expect(await admin.customer.findUniqueOrThrow({ where: { id: f.customer.id } })).toMatchObject({ participantStaffId: null, customerCode: f.customer.customerCode });
    expect(await admin.pointLedgerEntry.count({ where: { storeId: f.store.id } })).toBe(0);
  }, 90000);

  it("auto-queues a scheduled login-disabled worker, separates later private visits and awards only the general customer", async () => {
    const f = await fixture(), date = businessDayLabel(new Date(), "Asia/Tokyo");
    await saveSchedule(runtime, { staffId: f.participant.id, staffName: f.participant.name, businessDate: date, startedAtLocal: `${date}T10:00`, endedAtLocal: `${date}T18:00`, autoJoin: true, expectedRevision: 0, requestKey: randomUUID(), reason }, f.managerActor);
    const opened = await openBusinessDay(runtime, randomUUID(), f.ownerActor);
    const work = await admin.visit.findFirstOrThrow({ where: { storeId: f.store.id, customer: { participantStaffId: f.participant.id } }, include: { customer: true } });
    expect(work).toMatchObject({ businessDayId: opened.day.id, status: "WAITING", staffPrivate: false });
    expect(await admin.dailyReportShift.count({ where: { storeId: f.store.id } })).toBe(0);
    await checkOutVisit(runtime, work.id, f.ownerActor);
    expect(await admin.pointLedgerEntry.count({ where: { storeId: f.store.id } })).toBe(0);
    const privateJoin = await join(f, "CUSTOMER");
    expect(privateJoin.visitId).not.toBe(work.id);
    expect(await admin.visit.findUniqueOrThrow({ where: { id: privateJoin.visitId } })).toMatchObject({ customerId: f.customer.id, staffPrivate: true, status: "WAITING" });
    await checkOutVisit(runtime, privateJoin.visitId, f.ownerActor);
    expect(await admin.pointLedgerEntry.count({ where: { storeId: f.store.id } })).toBe(0);
    expect(await admin.checkoutPointReceipt.count({ where: { storeId: f.store.id } })).toBe(0);
    const generalVisit = await checkInVisit(runtime, f.generalCustomer.id, f.ownerActor);
    await checkOutVisit(runtime, generalVisit, f.ownerActor);
    expect(await admin.checkoutPointReceipt.findUniqueOrThrow({ where: { storeId_visitId: { storeId: f.store.id, visitId: generalVisit } } })).toMatchObject({ earnedPoints: 1 });
    expect((await admin.pointLedgerEntry.aggregate({ where: { storeId: f.store.id, customerId: f.generalCustomer.id }, _sum: { delta: true } }))._sum.delta).toBe(1);
  }, 90000);

  it("rejects reuse of a request key for another mode and serializes competing work/private check-ins", async () => {
    const f = await fixture(); await openBusinessDay(runtime, randomUUID(), f.ownerActor);
    const requestKey = randomUUID(), first = await join(f, "WORK", requestKey);
    expect((await join(f, "WORK", requestKey)).replayed).toBe(true);
    await expect(join(f, "CUSTOMER", requestKey)).rejects.toBeInstanceOf(StaffParticipationConflictError);
    await checkOutVisit(runtime, first.visitId, f.ownerActor);
    const outcomes = await Promise.allSettled([join(f, "WORK"), join(f, "CUSTOMER")]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(result => result.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(StaffParticipationConflictError);
    expect(await admin.visit.count({ where: { storeId: f.store.id, status: { in: ["WAITING", "PLAYING"] } } })).toBe(1);
  }, 90000);

  it("enforces the same-person conflict through normal reception and QR approval", async () => {
    const f = await fixture(), opened = await openBusinessDay(runtime, randomUUID(), f.ownerActor), work = await join(f, "WORK");
    await expect(checkInVisit(runtime, f.customer.id, f.ownerActor)).rejects.toBeInstanceOf(DuplicateOpenVisitError);
    await admin.qrReceptionSetting.create({ data: { storeId: f.store.id, enabled: true, revision: 1 } });
    const request = await admin.qrReceptionRequest.create({ data: { storeId: f.store.id, businessDayId: opened.day.id, stationRevision: 1, tokenHash: randomBytes(32).toString("hex"), submittedName: f.customer.internalName, receiptCode: randomBytes(4).toString("hex").toUpperCase(), expiresAt: new Date(Date.now() + 30 * 60000) } });
    const review = { requestId: request.id, mode: "existing" as const, customerId: f.customer.id, newName: "", personConfirmed: true as const, differentPersonConfirmed: false };
    await expect(approveReceptionRequest(runtime, review, f.ownerActor)).rejects.toBeInstanceOf(QrReceptionError);
    expect(await admin.qrReceptionRequest.findUniqueOrThrow({ where: { id: request.id } })).toMatchObject({ status: "PENDING", visitId: null });
    await checkOutVisit(runtime, work.visitId, f.ownerActor);
    const accepted = await approveReceptionRequest(runtime, review, f.ownerActor);
    expect(await admin.visit.findUniqueOrThrow({ where: { id: accepted.visitId! } })).toMatchObject({ customerId: f.customer.id, staffPrivate: true });
  }, 90000);

  it("blocks changing links while work, the old private customer or the new target has an open visit", async () => {
    const f = await fixture(); await openBusinessDay(runtime, randomUUID(), f.ownerActor);
    const work = await join(f, "WORK");
    await expect(linkStaffCustomer(runtime, linkInput(f, f.generalCustomer.customerCode), f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await checkOutVisit(runtime, work.visitId, f.ownerActor);
    const guest = await join(f, "CUSTOMER");
    await expect(linkStaffCustomer(runtime, linkInput(f, f.generalCustomer.customerCode), f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await checkOutVisit(runtime, guest.visitId, f.ownerActor);
    await checkInVisit(runtime, f.generalCustomer.id, f.ownerActor);
    await expect(linkStaffCustomer(runtime, linkInput(f, f.generalCustomer.customerCode), f.managerActor)).rejects.toBeInstanceOf(StaffSetupError);
    expect(await admin.staffCustomerLink.findUniqueOrThrow({ where: { storeId_staffId: { storeId: f.store.id, staffId: f.participant.id } } })).toMatchObject({ customerId: f.customer.id, revision: 1 });
    expect(await admin.staffSetupRequest.count({ where: { storeId: f.store.id, operation: "LINK_CUSTOMER" } })).toBe(1);
  }, 90000);

  it("rejects foreign staff and customers, staff-level setup, login-disabled actors and revoked actor versions", async () => {
    const f = await fixture(false), other = await fixture(false);
    await expect(linkStaffCustomer(runtime, { ...linkInput(f, f.customer.customerCode, 0), staffId: other.participant.id }, f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await expect(linkStaffCustomer(runtime, linkInput(f, other.customer.customerCode, 0), f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await expect(linkStaffCustomer(runtime, linkInput(f, f.customer.customerCode, 0), f.staffActor)).rejects.toBeInstanceOf(StaffSetupError);
    await expect(linkStaffCustomer(runtime, linkInput(f, f.customer.customerCode, 0), { ...f.ownerActor, staffId: f.participant.id })).rejects.toBeInstanceOf(StaffSetupError);
    await admin.staff.update({ where: { id: f.owner.id }, data: { sessionVersion: { increment: 1 } } });
    await expect(linkStaffCustomer(runtime, linkInput(f, f.customer.customerCode, 0), f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await expect(join(f, "WORK")).rejects.toBeInstanceOf(StaffParticipantUnavailableError);
    expect(await admin.staffCustomerLink.count({ where: { storeId: f.store.id } })).toBe(0);
    expect(await admin.visit.count({ where: { storeId: f.store.id } })).toBe(0);
  }, 90000);

  it("requires explicit existing-customer linking for a same-name record and creates no public consent implicitly", async () => {
    const f = await fixture(false), newCustomer = { ...linkInput(f, "", 0), newCustomer: true };
    const count = await admin.customer.count({ where: { storeId: f.store.id } });
    await expect(linkStaffCustomer(runtime, newCustomer, f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    expect(await admin.customer.count({ where: { storeId: f.store.id } })).toBe(count);
    await linkStaffCustomer(runtime, linkInput(f, f.customer.customerCode, 0), f.ownerActor);
    await expect(linkStaffCustomer(runtime, { ...newCustomer, expectedRevision: 1, requestKey: randomUUID() }, f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    const second = await createParticipationStaff(runtime, { name: "別の架空参加者", requestKey: randomUUID(), reason }, f.ownerActor);
    await linkStaffCustomer(runtime, { ...newCustomer, staffId: second.id, requestKey: randomUUID() }, f.managerActor);
    const linked = await admin.staffCustomerLink.findUniqueOrThrow({ where: { storeId_staffId: { storeId: f.store.id, staffId: second.id } }, include: { customer: { include: { publicProfile: true } } } });
    expect(linked.customer).toMatchObject({ participantStaffId: null, isActive: true, publicProfile: null });
    expect(await admin.customer.count({ where: { storeId: f.store.id } })).toBe(count + 1);
  }, 90000);

  it("lets only an owner deactivate a participant after work ends while preserving an active private customer", async () => {
    const f = await fixture(); await openBusinessDay(runtime, randomUUID(), f.ownerActor);
    for (const actor of [f.managerActor, f.staffActor]) await expect(deactivateParticipationStaff(runtime, deactivateInput(f), actor)).rejects.toBeInstanceOf(StaffSetupError);
    const work = await join(f, "WORK");
    await expect(deactivateParticipationStaff(runtime, deactivateInput(f), f.ownerActor)).rejects.toBeInstanceOf(StaffSetupError);
    await checkOutVisit(runtime, work.visitId, f.ownerActor);
    const guest = await join(f, "CUSTOMER");
    for (const actor of [f.managerActor, f.staffActor, { ...f.ownerActor, sessionVersion: 1 }]) {
      await expect(runtime.$queryRawUnsafe('SELECT public.app_deactivate_participant_staff($1::text,$2::text,$3::text,$4::integer)', f.participant.id, f.store.id, actor.staffId, actor.sessionVersion)).rejects.toMatchObject({ meta: { code: "42501" } });
    }
    await expect(runtime.$queryRawUnsafe('SELECT public.app_deactivate_participant_staff($1::text,$2::text,$3::text,$4::integer)', f.owner.id, f.store.id, f.owner.id, 0)).rejects.toMatchObject({ meta: { code: "42501" } });
    await deactivateParticipationStaff(runtime, deactivateInput(f), f.ownerActor);
    expect(await admin.auditLog.count({ where: { storeId: f.store.id, action: "STAFF_PARTICIPANT_DEACTIVATE_DB", entityId: f.participant.id } })).toBe(1);
    expect(await admin.staff.findUniqueOrThrow({ where: { id: f.participant.id } })).toMatchObject({ isActive: false, loginEnabled: false, sessionVersion: 1 });
    expect(await admin.customer.findUniqueOrThrow({ where: { id: f.customer.id } })).toMatchObject({ isActive: true, participantStaffId: null });
    expect(await admin.visit.findUniqueOrThrow({ where: { id: guest.visitId } })).toMatchObject({ status: "WAITING", staffPrivate: true });
    await checkOutVisit(runtime, guest.visitId, f.ownerActor);
    const returning = await checkInVisit(runtime, f.customer.id, f.ownerActor);
    expect(await admin.visit.findUniqueOrThrow({ where: { id: returning } })).toMatchObject({ staffPrivate: true, status: "WAITING" });
  }, 90000);

  it("rolls the staff, SQL-function audit and request journal back if the final audit fails", async () => {
    const f = await fixture(false), failure = new Error("SYNTHETIC_STAFF_MODE_AUDIT_FAILURE");
    const before = {
      staff: await admin.staff.count({ where: { storeId: f.store.id } }),
      audits: await admin.auditLog.count({ where: { storeId: f.store.id } }),
      requests: await admin.staffSetupRequest.count({ where: { storeId: f.store.id } }),
    };
    const broken = { $transaction: (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => runtime.$transaction(tx => work(new Proxy(tx, {
      get(target, key) {
        if (key === "auditLog") return { create: async (args: Prisma.AuditLogCreateArgs) => {
          if (args.data.action === "STAFF_SETUP_CREATE_PARTICIPANT") throw failure;
          return target.auditLog.create(args);
        } };
        const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
      },
    })), { maxWait: 10000, timeout: 30000 }) } as unknown as Pick<PrismaClient, "$transaction">;
    await expect(createParticipationStaff(broken, { name: "監査失敗で残らない参加者", requestKey: randomUUID(), reason }, f.ownerActor)).rejects.toBe(failure);
    expect(await admin.staff.count({ where: { storeId: f.store.id } })).toBe(before.staff);
    expect(await admin.auditLog.count({ where: { storeId: f.store.id } })).toBe(before.audits);
    expect(await admin.staffSetupRequest.count({ where: { storeId: f.store.id } })).toBe(before.requests);
  }, 90000);
  it("rolls participant deactivation and its DB audit back if the request audit fails", async () => {
    const f = await fixture(), failure = new Error("SYNTHETIC_DEACTIVATION_AUDIT_FAILURE");
    const input = deactivateInput(f), before = await admin.auditLog.count({ where: { storeId: f.store.id } });
    const broken = { $transaction: (work: (tx: Prisma.TransactionClient) => Promise<unknown>) => runtime.$transaction(tx => work(new Proxy(tx, {
      get(target, key) {
        if (key === "auditLog") return { create: async (args: Prisma.AuditLogCreateArgs) => {
          if (args.data.action === "STAFF_SETUP_DEACTIVATE") throw failure;
          return target.auditLog.create(args);
        } };
        const value = Reflect.get(target, key); return typeof value === "function" ? value.bind(target) : value;
      },
    })), { maxWait: 10000, timeout: 30000 }) } as unknown as Pick<PrismaClient, "$transaction">;
    await expect(deactivateParticipationStaff(broken, input, f.ownerActor)).rejects.toBe(failure);
    expect(await admin.staff.findUniqueOrThrow({ where: { id: f.participant.id } })).toMatchObject({ isActive: true, loginEnabled: false, sessionVersion: 0 });
    expect(await admin.auditLog.count({ where: { storeId: f.store.id } })).toBe(before);
    expect(await admin.staffSetupRequest.count({ where: { storeId: f.store.id, requestKey: input.requestKey } })).toBe(0);
    await deactivateParticipationStaff(runtime, input, f.ownerActor);
    expect(await admin.auditLog.count({ where: { storeId: f.store.id, action: "STAFF_PARTICIPANT_DEACTIVATE_DB", entityId: f.participant.id } })).toBe(1);
  }, 90000);

});
