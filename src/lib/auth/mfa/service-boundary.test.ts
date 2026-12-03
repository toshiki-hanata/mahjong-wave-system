import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { acknowledgeMfaCodes, beginMfaChallenge, beginMfaReplacement, completeMfaChallenge, getMfaChallengeView, recoverMfaChallenge } from "./service";
import { newPendingToken, pendingTokenHash, signMfaChallengeToken } from "./crypto";
const query = vi.fn(), transaction = vi.fn();
const database = { staffMfaChallenge: { findUnique: query }, $transaction: transaction } as unknown as PrismaClient;
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());
describe("anonymous MFA service boundaries", () => {
  it.each([null, "", "bad", "x".repeat(10000)])("rejects an absent or malformed pending identity before any database operation %#", async token => {
    expect(await getMfaChallengeView(database, token)).toBeNull();
    expect((await completeMfaChallenge(database, token, "123456", "")).status).toBe("INVALID");
    expect((await recoverMfaChallenge(database, token, "a".repeat(32))).status).toBe("INVALID");
    expect((await acknowledgeMfaCodes(database, token)).status).toBe("INVALID");
    expect(query).not.toHaveBeenCalled(); expect(transaction).not.toHaveBeenCalled();
  });
});

describe("participation-only staff MFA boundaries", () => {
  beforeEach(() => vi.stubEnv("STAFF_MFA_ENCRYPTION_KEY", Buffer.alloc(32, 83).toString("base64")));

  it.each(["ENROLL", "VERIFY", "REPLACE", "ACKNOWLEDGE"] as const)("rejects an already issued %s challenge when staff login is disabled", async kind => {
    const now = new Date(), raw = newPendingToken();
    const row = {
      id: "fixture-challenge", tokenHash: pendingTokenHash(raw), storeId: "fixture-store", staffId: "fixture-owner",
      kind, role: "OWNER", sessionVersion: 3, mfaVersion: 2, createdAt: now,
      expiresAt: new Date(now.getTime() + 300000), consumedAt: null, verifiedAt: null,
      secretCiphertext: null, recoveryCiphertext: null, ipBucketKey: null, loginBucketKey: null,
      profile: {
        version: 2, enabledAt: kind === "ENROLL" ? null : now,
        staff: { isActive: true, loginEnabled: true, role: "OWNER", sessionVersion: 3, loginId: "fixture-owner", store: { isActive: true } },
      },
    };
    const challengeUpdate = vi.fn(), auditCreate = vi.fn();
    const queryRaw = vi.fn(async (sql: TemplateStringsArray) => sql.join().includes("clock_timestamp") ? [{ now }] : [{ id: row.storeId }]);
    const tx = {
      $queryRaw: queryRaw,
      staffMfa: { updateMany: vi.fn(async () => ({ count: 1 })) },
      staffMfaChallenge: { findUnique: vi.fn(async () => row), update: challengeUpdate },
      auditLog: { create: auditCreate },
    };
    const db = {
      $queryRaw: queryRaw,
      staffMfaChallenge: { findUnique: vi.fn(async () => row) },
      $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
    } as unknown as PrismaClient;
    const token = signMfaChallengeToken(raw, row);
    expect(await getMfaChallengeView(db, token)).not.toBeNull();

    row.profile.staff.loginEnabled = false;
    expect(await getMfaChallengeView(db, token)).toBeNull();
    expect((await completeMfaChallenge(db, token, "123456", "")).status).toBe("INVALID");
    expect((await recoverMfaChallenge(db, token, "a".repeat(32))).status).toBe("INVALID");
    expect((await acknowledgeMfaCodes(db, token)).status).toBe("INVALID");
    expect(challengeUpdate).not.toHaveBeenCalled(); expect(auditCreate).not.toHaveBeenCalled();
  });

  it("does not begin authentication or factor replacement for login-disabled staff", async () => {
    const now = new Date(), actor = { id: "fixture-owner", storeId: "fixture-store", role: "OWNER" as const, sessionVersion: 3 };
    const tx = {
      $queryRaw: async (sql: TemplateStringsArray) => sql.join().includes("clock_timestamp") ? [{ now }] : [{ id: actor.storeId }],
      staff: { findFirst: vi.fn(async ({ where }: { where: { loginEnabled?: boolean } }) => where.loginEnabled ? null : { ...actor, isActive: true, loginEnabled: false }) },
      staffMfa: { updateMany: vi.fn(async () => ({ count: 1 })), findUnique: vi.fn(async () => ({ enabledAt: now, secretCiphertext: "fixture" })) },
    };
    const db = { $transaction: async (work: (client: typeof tx) => Promise<unknown>) => work(tx) } as unknown as PrismaClient;
    expect((await beginMfaChallenge(db, actor, { allowed: true, delayMs: 0, keys: [] })).status).toBe("INVALID");
    expect((await beginMfaReplacement(db, actor, "fixture-password", "123456")).status).toBe("INVALID");
  });
});
