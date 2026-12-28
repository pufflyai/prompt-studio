import { expandHomePath, isPackagedRuntime, resolvePstDbPath, resolvePstHome, resolvePstStoragePath } from "pst-paths";

export const DEFAULT_REGISTRY_REF = "psx:https://base.prompt.studio/psx";
const DEFAULT_EVENT_BUFFER_SIZE = 1000;
const DEFAULT_AUTOMATION_RUNS_PER_MINUTE = 60;

export type ExtensionRelease =
  | { source: "git"; ref: string }
  | { source: "registry"; ref: string }
  | { source: "workspace"; ref: string; root: string };

export interface AppConfig {
  /** Private file with this device's cloud login. Defaults to `native-account.json` beside the database. */
  accountFile?: string;
  database: { path: string; engine?: "pglite" | "sqlite" };
  storage: { root: string };
  sync: { eventBufferSize: number };
  automation: { runsPerMinute: number };
  extensions: {
    buildWebviews: boolean;
    release: ExtensionRelease | null;
  };
  transport: { terminalOrigins: string[] };
}

interface ResolveAppConfigInput {
  env: Record<string, string | undefined>;
  defaultExtensionReleaseRef?: string;
  defaultExtensionSourceRoot?: string;
}

const resolveEventBufferSize = (value: string | undefined) => {
  if (!value) return DEFAULT_EVENT_BUFFER_SIZE;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_EVENT_BUFFER_SIZE;
  return Math.floor(parsed);
};

const resolveAutomationRunsPerMinute = (value: string | undefined) => {
  if (!value) return DEFAULT_AUTOMATION_RUNS_PER_MINUTE;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_AUTOMATION_RUNS_PER_MINUTE;
  return Math.floor(parsed);
};

const resolvePath = (configured: string | undefined, fallback: string, home: string | undefined) =>
  configured ? expandHomePath(configured, home) : fallback;

const resolveRelease = (input: ResolveAppConfigInput): ExtensionRelease | null => {
  const configuredRef = input.env.PSTDIO_EXTENSION_RELEASE_REF?.trim();
  const ref = (configuredRef ?? input.defaultExtensionReleaseRef)?.trim() || undefined;
  const root =
    input.env.PSTDIO_EXTENSION_SOURCE_ROOT?.trim() ||
    (configuredRef === undefined ? input.defaultExtensionSourceRoot : undefined);

  if (root && isPackagedRuntime()) throw new Error("A packaged host cannot use a development extension source root.");
  if (root && !ref) {
    throw new Error("PSTDIO_EXTENSION_SOURCE_ROOT requires PSTDIO_EXTENSION_RELEASE_REF");
  }
  if (root && ref) return { source: "workspace", ref, root };
  if (ref?.startsWith("psx:")) return { source: "registry", ref };
  if (ref) return { source: "git", ref };
  return { source: "registry", ref: DEFAULT_REGISTRY_REF };
};

export const resolveAppConfig = (input: ResolveAppConfigInput): AppConfig => {
  const engine = input.env.PSTDIO_DB_ENGINE?.trim();
  if (engine && engine !== "pglite" && engine !== "sqlite") throw Error("Unknown PSTDIO_DB_ENGINE");
  if (engine === "sqlite") {
    const env = input.env;
    if (!env.PSTDIO_HOME?.trim() || resolvePstHome({ env }) === resolvePstHome({ env: { HOME: env.HOME } }))
      throw Error("SQLite requires an isolated PSTDIO_HOME");
    if (env.PSTDIO_DB_PATH || env.PSTDIO_STORAGE_PATH || env.PSTDIO_ACCOUNT_FILE)
      throw Error("SQLite requires database, account and storage paths derived from PSTDIO_HOME");
  }
  const home = input.env.HOME?.trim() || undefined;
  return {
    ...(input.env.PSTDIO_ACCOUNT_FILE ? { accountFile: input.env.PSTDIO_ACCOUNT_FILE } : {}),
    database: {
      ...(engine === "sqlite" ? { engine: "sqlite" as const } : {}),
      path: resolvePath(input.env.PSTDIO_DB_PATH, resolvePstDbPath({ env: input.env }), home),
    },
    storage: {
      root: resolvePath(input.env.PSTDIO_STORAGE_PATH, resolvePstStoragePath({ env: input.env }), home),
    },
    sync: { eventBufferSize: resolveEventBufferSize(input.env.PSTDIO_EVENT_BUS_BUFFER_SIZE) },
    automation: {
      runsPerMinute: resolveAutomationRunsPerMinute(input.env.PSTDIO_AUTOMATION_RUNS_PER_MINUTE),
    },
    extensions: {
      buildWebviews: input.env.PSTDIO_EXTENSION_WEBVIEW_BUILDS !== "0",
      release: resolveRelease(input),
    },
    transport: {
      terminalOrigins:
        input.env.PSTDIO_TERMINAL_ORIGINS?.split(",")
          .map((origin) => origin.trim())
          .filter(Boolean) ?? [],
    },
  };
};
