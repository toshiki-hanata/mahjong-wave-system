export declare const REQUIRED_OPERATIONAL_FLAGS: readonly ["STAFF_CUSTOMER_VISITS_ENABLED", "STAFF_SCHEDULES_ENABLED", "CHECKOUT_POINTS_ENABLED"];
export declare class OperationalConfigurationError extends Error { constructor(); }
export declare function assertOperationalConfiguration(env?: Readonly<Record<string, string | undefined>>): void;
