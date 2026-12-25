export const sqliteMarkerName = ".pstdio-sqlite-home-v1";

export const isExperimentalSqliteEnabled = (environment: Record<string, string | undefined> = process.env) =>
  environment.PSTDIO_EXPERIMENTAL_SQLITE === "1";

export const selectDatabaseProvider = (environment: Record<string, string | undefined> = process.env) =>
  isExperimentalSqliteEnabled(environment) ? ("sqlite" as const) : ("legacy" as const);

// A caller that specifically requests a legacy worker must not override provider selection.
export const requireLegacyAppDatabaseProvider = (environment: Record<string, string | undefined> = process.env) => {
  if (selectDatabaseProvider(environment) !== "legacy")
    throw new Error("The legacy app database is disabled while experimental SQLite is selected.");
};
