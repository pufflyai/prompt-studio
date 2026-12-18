// Only translate public settings. Extension processes can already have unrelated PST_* variables.
// Keep the original keys for older children, including an explicit empty override.
const settings = [
  "HOME",
  "DB_PATH",
  "STORAGE_PATH",
  "API_URL",
  "API_PORT",
  "DISABLE_API_AUTO_START",
  "PROJECT_ID",
  "SESSION_ID",
  "ACCOUNT_MANAGER_ORIGIN",
  "EXTENSION_RELEASE_REF",
  "DEFAULT_EXTENSIONS",
  "AUTOMATION_RUNS_PER_MINUTE",
  "EVENT_BUS_BUFFER_SIZE",
  "LOG_LEVEL",
  "LOG_PATH",
  "LOG_TARGETS",
] as const;

export const applyRuntimeEnvironment = (env: NodeJS.ProcessEnv) => {
  for (const setting of settings) {
    const value = env[`PST_${setting}`];
    if (value !== undefined) env[`PSTDIO_${setting}`] ??= value;
  }
};
