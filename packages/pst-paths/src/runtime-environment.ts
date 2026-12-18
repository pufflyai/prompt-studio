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

// A previous host may already have granted a process access to a short name.
// Never create credential aliases, including when both values match.
export const reservedRuntimeTokens = ["PST_API_TOKEN", "PST_INVOCATION_TOKEN", "PST_AUTOMATION_TOKEN"];

export const applyRuntimeEnvironment = (env: NodeJS.ProcessEnv, apiPort?: string) => {
  for (const short of reservedRuntimeTokens) {
    const original = short.replace(/^PST_/, "PSTDIO_");
    if (env[short] !== undefined && env[original] !== undefined && env[short] !== env[original])
      throw new Error(`Conflicting credentials for ${original}.`);
  }
  // A short alias must never retarget an existing API connection or its bearer token.
  const explicitEndpoint =
    apiPort !== undefined ||
    env.PSTDIO_API_URL !== undefined ||
    env.PSTDIO_API_PORT !== undefined ||
    env.PSTDIO_API_TOKEN !== undefined ||
    env.PSTDIO_INVOCATION_TOKEN !== undefined ||
    env.PSTDIO_AUTOMATION_TOKEN !== undefined;
  for (const setting of settings) {
    if (explicitEndpoint && (setting === "API_URL" || setting === "API_PORT")) continue;
    const value = env[`PST_${setting}`];
    if (value !== undefined) env[`PSTDIO_${setting}`] ??= value;
  }
};
