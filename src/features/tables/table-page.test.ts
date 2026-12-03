import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Role } from "@prisma/client";
import TablesPage from "@/app/admin/(protected)/tables/page";
import { getTablePageData } from "./table-queries";
import { requireRole } from "@/lib/auth/current-staff";
import { TableWorkspace } from "./table-workspace";
import { tableOperationRoles } from "./table-permissions";

const fixture = vi.hoisted(() => ({ database: {} as object | null }));
vi.mock("@/lib/prisma", () => ({ get prisma() { return fixture.database; } }));
vi.mock("@/lib/auth/current-staff", () => ({ requireRole: vi.fn() }));
vi.mock("./table-queries", () => ({ getTablePageData: vi.fn() }));
vi.mock("./table-actions", () => ({ CreateTableForm: () => null, DeactivateTableForm: () => null, EndTableForm: () => null, StartTableForm: () => null, TableMasterForm: () => null }));
vi.mock("./member-change-form", () => ({ MemberChangeForm: () => null }));

type PageData = Awaited<ReturnType<typeof getTablePageData>>;
const staff = { id: "fixture-staff", storeId: "fixture-store", name: "架空スタッフ", storeName: "架空店舗", storeTimezone: "Asia/Tokyo", role: Role.STAFF, sessionVersion: 0, sessionIssuedAt: Date.now(), sessionLastActiveAt: Date.now() };
function table(index: number, free = false, active = true): PageData["tables"][number] {
  return { id: `fixture-table-${index}`, name: `検証卓${index}`, sortOrder: index, isActive: active, sessions: free ? [{ id: `fixture-session-${index}`, startedAt: new Date("2026-11-16T03:00:00Z"), _count: { games: 1 }, seats: [] }] : [] };
}
async function render(params: { state?: string | string[]; inactive?: string } = {}) {
  return renderToStaticMarkup(await TablesPage({ searchParams: Promise.resolve(params) }));
}
beforeEach(() => {
  vi.clearAllMocks(); fixture.database = {};
  vi.mocked(requireRole).mockResolvedValue(staff);
  vi.mocked(getTablePageData).mockResolvedValue({ tables: [...Array.from({ length: 8 }, (_, i) => table(i + 1, i >= 5)), table(99, false, false)], waitingVisits: [], recentSessions: [] });
});

describe("table list for store operations", () => {
  it("uses configured table counts rather than a fixed seven, excluding archived tables", async () => {
    const html = await render();
    expect(html.match(/class="panel table-operation-card"/g)).toHaveLength(8);
    expect(html).toContain("すべての営業卓</span><strong>8<small>");
    expect(html).toContain("空き卓</span><strong>5<small>");
    expect(html).toContain("フリー</span><strong>3<small>");
    expect(html).not.toContain("検証卓99");
    expect(requireRole).toHaveBeenCalledWith(tableOperationRoles);
    expect(getTablePageData).toHaveBeenCalledWith(fixture.database, staff.storeId);
  });
  it("filters available tables without changing the overview totals", async () => {
    const html = await render({ state: "available" });
    expect(html.match(/class="panel table-operation-card"/g)).toHaveLength(5);
    expect(html).not.toContain("検証卓6");
    expect(html.match(/<a[^>]*aria-current="page"[^>]*>/g)?.join("")).toContain('href="/admin/tables?state=available"');
    expect(html).toContain("フリー</span><strong>3<small>");
  });
  it("filters free tables and sends the selected session to its own operation screen", async () => {
    const html = await render({ state: "free" });
    expect(html.match(/class="panel table-operation-card"/g)).toHaveLength(3);
    expect(html).not.toContain("検証卓1");
    expect(html).toContain("/admin/tables/session/fixture-session-6");
    expect(html).not.toContain("/games/new");
  });
  it("does not expose archived tables to STAFF even with a crafted URL", async () => {
    const html = await render({ inactive: "1" });
    expect(html).not.toContain("検証卓99");
    expect(html).not.toContain("卓マスタを編集");
    expect(html).not.toContain("保管・無効の卓");
    vi.mocked(requireRole).mockResolvedValue({ ...staff, role: Role.MANAGER });
    const manager = await render({ inactive: "1" });
    expect(manager).not.toContain("検証卓99");
    expect(manager).toContain('href="/admin/tables/settings"');
    expect(renderToStaticMarkup(await TableWorkspace({mode:"settings"}))).toContain("検証卓99");
    const filtered = await render({ inactive: "1", state: "free" });
    expect(filtered).not.toContain("検証卓99");
  });
  it.each(["unknown", ["free", "available"]])("falls back to all tables for invalid or repeated filters: %s", async (state) => {
    const html = await render({ state });
    expect(html.match(/class="panel table-operation-card"/g)).toHaveLength(8);
    expect(html.match(/<a[^>]*aria-current="page"[^>]*>/g)?.join("")).toContain('href="/admin/tables"');
  });
  it("explains an empty filter and does not treat missing DB data as zero known tables", async () => {
    vi.mocked(getTablePageData).mockResolvedValue({ tables: [table(1)], waitingVisits: [], recentSessions: [] });
    expect(await render({ state: "free" })).toContain("該当する営業卓はありません。");
    vi.mocked(getTablePageData).mockResolvedValue({ tables: [table(1, true)], waitingVisits: [], recentSessions: [] });
    expect(await render({ state: "available" })).toContain("該当する営業卓はありません。");
    fixture.database = null;
    vi.mocked(getTablePageData).mockResolvedValue({ tables: [], waitingVisits: [], recentSessions: [] });
    const html = await render();
    expect(html).toContain("データベースに接続できません。");
    expect(html).toContain("空き卓</span><strong>—<small>");
  });
  it("rejects another store session or table URL instead of rendering its controls", async () => {
    await expect(TableWorkspace({mode:"session",target:"other-store-session"})).rejects.toMatchObject({digest:"NEXT_HTTP_ERROR_FALLBACK;404"});
    await expect(TableWorkspace({mode:"start",target:"other-store-table"})).rejects.toMatchObject({digest:"NEXT_HTTP_ERROR_FALLBACK;404"});
    expect(getTablePageData).toHaveBeenCalledWith(fixture.database,staff.storeId);
  });
  it("checks manager authority before loading table settings", async () => {
    vi.mocked(requireRole).mockImplementation(async roles => {if(!roles.includes(staff.role))throw Error("FORBIDDEN");return staff;});
    await expect(TableWorkspace({mode:"settings"})).rejects.toThrow("FORBIDDEN");
    expect(getTablePageData).not.toHaveBeenCalled();
  });

});
