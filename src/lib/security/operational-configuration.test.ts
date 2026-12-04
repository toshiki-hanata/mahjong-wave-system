import { describe, expect, it } from "vitest";
import { assertOperationalConfiguration, OperationalConfigurationError, REQUIRED_OPERATIONAL_FLAGS } from "./operational-configuration";
import { assertPilotReleaseReady } from "./release-readiness";

const ready = { VERCEL: "1", VERCEL_ENV: "preview", STAFF_CUSTOMER_VISITS_ENABLED: "true", STAFF_SCHEDULES_ENABLED: "true", CHECKOUT_POINTS_ENABLED: "true" };
describe("hosted operational configuration", () => {
  it("preserves the complete verified hosted profile", () => {
    expect(() => assertOperationalConfiguration(ready)).not.toThrow();
    expect(() => assertPilotReleaseReady(ready)).not.toThrow();
  });
  for (const flag of REQUIRED_OPERATIONAL_FLAGS) {
    it.each([undefined, "false", "", "TRUE", "1", " true "])("refuses a missing or noncanonical "+flag+" (%s)", value => {
      expect(() => assertPilotReleaseReady({ ...ready, [flag]: value })).toThrow(OperationalConfigurationError);
    });
  }
  it("does not let a missing project, origin, MFA or other feature switch bypass the operational profile", () => {
    expect(() => assertPilotReleaseReady({ VERCEL_ENV: "preview", TRIAL_SKIP_STAFF_MFA: "false", CUSTOMER_AUTH_ENABLED: "false" })).toThrow(OperationalConfigurationError);
  });
  it.each([undefined, "", "preveiw", "Preview"])("refuses an unidentified hosted stage (%s)", stage => {
    expect(() => assertOperationalConfiguration({ ...ready, VERCEL_ENV: stage })).toThrow(OperationalConfigurationError);
  });
  it("retains local production builds and disabled feature paths for isolated tests", () => {
    for (const env of [{}, { NODE_ENV: "test" }, { NODE_ENV: "production", STAFF_CUSTOMER_VISITS_ENABLED: "false" }]) expect(() => assertPilotReleaseReady(env)).not.toThrow();
  });
  it("keeps the management MFA production hold even with all operational flags", () => {
    expect(() => assertPilotReleaseReady({ ...ready, VERCEL_ENV: "production", STAFF_MFA_RELEASE_APPROVED: "true" })).toThrow("管理者MFA");
  });
  it("never includes environment values or credentials in its error", () => {
    try {
      assertPilotReleaseReady({ ...ready, STAFF_CUSTOMER_VISITS_ENABLED: "PRIVATE_SENTINEL", DATABASE_URL: "PRIVATE_DATABASE_SENTINEL", SESSION_SECRET: "PRIVATE_SECRET_SENTINEL" });
      expect.fail("An invalid hosted profile was accepted");
    } catch (error) {
      expect(error).toBeInstanceOf(OperationalConfigurationError);
      expect(String(error)).not.toContain("PRIVATE_");
    }
  });
});
