import "server-only";
import { applicationDatabaseSchema, qualifiedSqlTableName } from "./sql-namespace";
import type { PrismaClient } from "@prisma/client";
import { productionDatabaseChecksRequired } from "./database-config";

const checked = new WeakMap<object, { until: number; promise: Promise<void> }>();

/** Enforces least privilege before authenticated access; does not grant or revoke any external privilege. */
export async function assertRuntimeDatabaseRole(database: Pick<PrismaClient, "$queryRaw">, env: Readonly<Record<string, string | undefined>> = process.env): Promise<void> {
  if (!productionDatabaseChecksRequired(env)) return;
  const cached = checked.get(database);
  if (cached && cached.until > Date.now()) return cached.promise;
  const promise = (async () => {
    const rows = await database.$queryRaw<Array<{ unsafe: boolean }>>`
      SELECT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolbypassrls OR r.oid = d.datdba
        OR EXISTS (SELECT 1 FROM pg_roles elevated WHERE (elevated.rolsuper OR elevated.rolcreatedb OR elevated.rolcreaterole OR elevated.rolbypassrls OR elevated.oid = d.datdba) AND pg_has_role(current_user, elevated.oid, 'MEMBER'))
        OR has_schema_privilege(current_user, ${applicationDatabaseSchema(env)}, 'CREATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("AuditLog", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("AuditLog", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("PointLedgerEntry", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("PointLedgerEntry", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffMfa", env)}, 'INSERT')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffMfa", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("LegacyPointMigration", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("LegacyPointMigration", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("LegacyPointChange", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("LegacyPointChange", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportRequest", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportRequest", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportCashEntry", env)}, 'DELETE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportStockMove", env)}, 'DELETE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportStockMove", env)}, 'signedQuantity', 'UPDATE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportStockMove", env)}, 'amountYen', 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportNote", env)}, 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportNote", env)}, 'DELETE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportCashEntry", env)}, 'amountYen', 'UPDATE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportCashEntry", env)}, 'customerId', 'UPDATE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportCashEntry", env)}, 'serviceDetails', 'UPDATE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportCashEntry", env)}, 'guestDetails', 'UPDATE')
        OR has_table_privilege(current_user, ${qualifiedSqlTableName("DailyReportSetEntry", env)}, 'DELETE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportSetEntry", env)}, 'amountYen', 'UPDATE')
        OR has_column_privilege(current_user, ${qualifiedSqlTableName("DailyReportSetEntry", env)}, 'quarterPriceYen', 'UPDATE')) AS unsafe
      FROM pg_roles r JOIN pg_database d ON d.datname = current_database()
      WHERE r.rolname = current_user`;
    if (rows.length !== 1 || rows[0].unsafe !== false) throw new Error("本番用DB権限の確認が必要です。");
    if(env.STAFF_CUSTOMER_VISITS_ENABLED==="true"){
      const setup=await database.$queryRaw<Array<{unsafe:boolean}>>`SELECT (has_table_privilege(current_user, ${qualifiedSqlTableName("StaffSetupRequest",env)}, 'UPDATE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffSetupRequest",env)}, 'DELETE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffCustomerLink",env)}, 'DELETE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("Staff",env)}, 'INSERT') OR has_column_privilege(current_user, ${qualifiedSqlTableName("Staff",env)}, 'loginEnabled', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("Staff",env)}, 'role', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("Staff",env)}, 'isActive', 'UPDATE') OR NOT has_function_privilege(current_user, 'public.app_create_participant_staff(text,text,text,text,text,integer)', 'EXECUTE') OR NOT has_function_privilege(current_user, 'public.app_deactivate_participant_staff(text,text,text,integer)', 'EXECUTE')) AS unsafe`;
      if(setup.length!==1||setup[0].unsafe!==false)throw new Error("スタッフ登録の権限を確認してください。");
    }
    if(env.STAFF_SCHEDULES_ENABLED==="true"){
      const schedule=await database.$queryRaw<Array<{unsafe:boolean}>>`SELECT (has_table_privilege(current_user, ${qualifiedSqlTableName("StaffScheduleRequest",env)}, 'UPDATE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffScheduleRequest",env)}, 'DELETE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("StaffSchedule",env)}, 'DELETE')) AS unsafe`;
      if(schedule.length!==1||schedule[0].unsafe!==false)throw new Error("シフト履歴の権限を確認してください。");
    }
    if(env.CHECKOUT_POINTS_ENABLED==="true"){
      const extra=await database.$queryRaw<Array<{unsafe:boolean}>>`SELECT (has_table_privilege(current_user, ${qualifiedSqlTableName("CheckoutPointReceipt",env)}, 'UPDATE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("CheckoutPointReceipt",env)}, 'DELETE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("PointOperation",env)}, 'UPDATE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("PointOperation",env)}, 'DELETE') OR has_table_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'DELETE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'threshold', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'customerId', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'title', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'description', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'goalId', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'receiptId', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'storeId', 'UPDATE') OR has_column_privilege(current_user, ${qualifiedSqlTableName("PointCoupon",env)}, 'createdAt', 'UPDATE')) AS unsafe`;
      if(extra.length!==1||extra[0].unsafe!==false)throw new Error("ポイント台帳の権限を確認してください。");
    }
  })();
  checked.set(database, { until: Date.now() + 60000, promise });
  try { await promise; } catch { checked.delete(database); throw new Error("本番用DB権限の確認が必要です。"); }
}
