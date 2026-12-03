import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const fixture = vi.hoisted(() => ({
  participating: false,
  role: "OWNER" as "OWNER" | "MANAGER" | "STAFF",
  participant: vi.fn(),
  rankingData: vi.fn(),
  settings: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {
  customer: { findFirst: fixture.participant },
  rankingSettings: { findUnique: fixture.settings },
  businessDay: { findFirst: async () => null },
  store: { findUnique: async () => ({ timezone: "Asia/Tokyo" }) },
} }));
vi.mock("@/lib/auth/current-staff", () => {
  const staff = () => ({
    id: "fixture-staff", storeId: "fixture-store", name: "架空スタッフ", storeName: "架空店舗", storeTimezone: "Asia/Tokyo",
    role: fixture.role, sessionVersion: 0, sessionIssuedAt: Date.now(), sessionLastActiveAt: Date.now(),
  });
  return { requireStaff: async () => staff(), requireRole: async () => staff() };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/app/admin/actions", () => ({ logoutAction: vi.fn() }));
vi.mock("@/components/layout/session-activity", () => ({ SessionActivity: () => null }));
vi.mock("@/components/layout/topbar", () => ({ Topbar: () => null }));
vi.mock("@/features/qr-reception/policy", () => ({ qrReceptionEnabled: () => false }));
vi.mock("@/features/points/rewards-panels", () => ({ PointReviewAlert: () => null }));
vi.mock("@/features/dashboard/get-dashboard-data", () => ({ getDashboardData: async () => null }));
vi.mock("@/features/customers/customer-form", () => ({ CustomerForm: () => null }));
vi.mock("@/features/customers/deactivate-customer-form", () => ({ DeactivateCustomerForm: () => null }));
vi.mock("@/app/admin/(protected)/customers/actions", () => ({ updateCustomerAction: vi.fn() }));
vi.mock("@/app/admin/(protected)/rankings/actions", () => ({ updateRankingSettingsAction: vi.fn() }));
vi.mock("@/features/customers/customer-search", () => ({ getCustomerDetails: async () => ({
  id: "fixture-customer", customerCode: "C001", internalName: "本人の内部名", isActive: true,
  createdAt: new Date("2026-10-01T00:00:00Z"), firstVisitAt: null, lastVisitAt: null, note: null, publicProfile: null,
}) }));
vi.mock("./ranking-queries", async importOriginal => {
  const original = await importOriginal<typeof import("./ranking-queries")>();
  const { calculateCustomerPerformance } = await import("./ranking-metrics");
  const customer = { id: "fixture-customer", internalName: "本人の内部名", customerCode: "C001", isActive: true };
  const stats = calculateCustomerPerformance([], customer);
  return {
    ...original,
    getStoreRankingData: fixture.rankingData,
    getCustomerPerformance: async () => ({ customer, allTime: stats, month: stats, recentGames: [], monthLabel: "2026年10月" }),
  };
});

import ProtectedAdminLayout from "@/app/admin/(protected)/layout";
import AdminDashboardPage from "@/app/admin/(protected)/page";
import CustomerDetailPage from "@/app/admin/(protected)/customers/[id]/page";
import RankingsPage from "@/app/admin/(protected)/rankings/page";
import RankingSettingsPage from "@/app/admin/(protected)/rankings/settings/page";

beforeEach(() => {
  vi.clearAllMocks(); fixture.participating = false; fixture.role = "OWNER";
  fixture.participant.mockImplementation(async () => fixture.participating ? { id: "fixture-customer" } : null);
  fixture.settings.mockResolvedValue(null);
  fixture.rankingData.mockResolvedValue({ bounds: null, minimumGames: 30, rows: [] });
});

describe("ranking visibility follows explicit customer consent", () => {
  it.each(["OWNER", "MANAGER", "STAFF"] as const)("updates sidebar entries for %s as the participant count changes from zero to one to zero", async role => {
    fixture.role = role;
    for (const participating of [false, true, false]) {
      fixture.participating = participating;
      const html = renderToStaticMarkup(await ProtectedAdminLayout({ children: null }));
      expect(html.includes('href="/admin/rankings"')).toBe(participating);
      expect(html.includes('href="/admin/rankings/settings"')).toBe(participating && role !== "STAFF");
    }
  });

  it("updates dashboard and customer links without removing the customer's own performance", async () => {
    for (const participating of [false, true, false]) {
      fixture.participating = participating;
      const dashboard = renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) }));
      const customer = renderToStaticMarkup(await CustomerDetailPage({ params: Promise.resolve({ id: "fixture-customer" }) }));
      expect(dashboard).toContain("営業ホーム");
      expect(dashboard).not.toContain('href="/admin/rankings"');
      expect(customer.includes('href="/admin/rankings?period=all&amp;metric=scoreTotal"')).toBe(participating);
      expect(customer).toContain("通算成績");
      expect(customer).toContain("最近の対局");
    }
  });

  it("returns not found for direct ranking and settings URLs while there are no consenting participants", async () => {
    await expect(RankingsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
    await expect(RankingSettingsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
    expect(fixture.rankingData).not.toHaveBeenCalled(); expect(fixture.settings).not.toHaveBeenCalled();

    fixture.participating = true;
    expect(renderToStaticMarkup(await RankingsPage({ searchParams: Promise.resolve({}) }))).toContain("店内ランキング");
    expect(renderToStaticMarkup(await RankingSettingsPage({ searchParams: Promise.resolve({}) }))).toContain("ランキング規定打数");

    fixture.participating = false;
    await expect(RankingsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
    await expect(RankingSettingsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
  });
});
