/** Required by both native Next configuration and the runtime instrumentation hook. */
export const REQUIRED_OPERATIONAL_FLAGS = Object.freeze([
  "STAFF_CUSTOMER_VISITS_ENABLED",
  "STAFF_SCHEDULES_ENABLED",
  "CHECKOUT_POINTS_ENABLED",
]);
export class OperationalConfigurationError extends Error {
  constructor() {
    super("営業機能の安全設定が不足しています。スタッフの勤務・私用参加、シフト、自動退店ポイントの公開設定を確認してください。");
    this.name = "OperationalConfigurationError";
  }
}
/** @param {Readonly<Record<string, string | undefined>>} [env] */
export function assertOperationalConfiguration(env = process.env) {
  const hosted = env.VERCEL === "1" || Boolean(env.VERCEL_ENV);
  if (!hosted) return;
  if (!["preview", "development", "production"].includes(env.VERCEL_ENV ?? "") || REQUIRED_OPERATIONAL_FLAGS.some(flag => env[flag] !== "true")) {
    throw new OperationalConfigurationError();
  }
}
