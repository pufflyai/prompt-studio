export const isExperimentalSqliteEnabled = (environment: Record<string, string | undefined> = process.env) =>
  environment.PSTDIO_EXPERIMENTAL_SQLITE === "1";

export const selectDatabaseProvider = (environment: Record<string, string | undefined> = process.env) =>
  isExperimentalSqliteEnabled(environment) ? ("sqlite" as const) : ("legacy" as const);

// The full API still needs the Phase 4 records and core-kind services. Keeping this boundary
// explicit prevents an app with missing tables from being mistaken for a supported SQLite host.
export const requireSupportedAppDatabaseProvider = (environment: Record<string, string | undefined> = process.env) => {
  const provider = selectDatabaseProvider(environment);
  if (provider === "sqlite")
    throw new Error(
      "sqlite_api_integration_pending: the experimental SQLite core is available through pstdio-db/sqlite; the full app requires the Phase 4 records integration.",
    );
  return provider;
};
