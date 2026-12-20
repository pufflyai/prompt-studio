/** Layer map and package rules for verify-boundaries.ts. */
// Workspace-internal dependencies each package may declare. Additions here are
// intentional architecture changes — update the docs when this map changes.
export const ALLOWED_WORKSPACE_DEPS: Record<string, string[]> = {
  "@pstdio/canvas": [],
  canvas: ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "social-radar": ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "pstdio-service-telemetry": [],
  // The benchmark result writer is a dependency-free leaf. Packages declare it only as a development
  // dependency for their benchmark files.
  "pstdio-benchmarks": [],
  "pstdio-account-manager": ["pstdio-logging", "pstdio-sync-contracts", "pstdio-service-telemetry"],
  "pstdio-psx": ["pstdio-extensions"],
  "pstdio-relay": ["pstdio-account-manager", "pstdio-sync", "pstdio-sync-contracts", "pstdio-service-telemetry"],
  "pstdio-relay-monitoring": ["pstdio-relay", "pstdio-service-telemetry", "pstdio-sync", "pstdio-sync-contracts"],
  "pstdio-api-contracts": ["pstdio-sync-contracts"],
  "pstdio-diagnostics": ["pstdio-api-contracts"],
  "pstdio-sync-contracts": [],
  "pstdio-records": ["pstdio-sync-contracts"],
  "pstdio-records-sync": ["pstdio-records", "pstdio-sync", "pstdio-sync-contracts", "pstdio-relay"],
  "pstdio-legacy-import": [
    "@pstdio/sdk",
    "pstdio-diagnostics",
    "pstdio-api-contracts",
    "pstdio-paths",
    "pstdio-sync",
    "pstdio-sync-contracts",
    "pstdio-benchmarks",
    "storage-scale-fixture",
  ],
  "storage-scale-fixture": [],
  "pstdio-sync": ["pstdio-sync-contracts", "storage-scale-fixture"],
  "pstdio-file-types": [],
  "pstdio-theme": [],
  "pstdio-paths": [],
  "pstdio-logging": ["pstdio-paths"],
  "pstdio-db": ["pstdio-legacy-import", "pstdio-api-contracts", "pstdio-benchmarks", "storage-scale-fixture"],
  "pstdio-wt": ["pstdio-file-types"],
  "pstdio-storage": ["pstdio-paths", "pstdio-sync-contracts"],
  "@pstdio/sdk": ["pstdio-api-contracts", "pstdio-sync", "pstdio-sync-contracts", "pstdio-records"],
  "pstdio-extensions": [
    "@pstdio/sdk",
    "pstdio-sync-contracts",
    "pstdio-api-contracts",
    "pstdio-diagnostics",
    "pstdio-paths",
    "pstdio-theme",
    "pstdio-records",
    "pstdio-legacy-import",
  ],
  "pstdio-api-runtime-host": ["pstdio-api-contracts", "pstdio-extensions"],
  // pstdio-api also declares the extensions and fixtures its tests install from source,
  // so changing one marks pstdio-api as affected.
  "pstdio-api": [
    "pstdio-diagnostics",
    "github",
    "workspaces",
    "pstdio-sync",
    "pstdio-sync-contracts",
    "pstdio-records",
    "pstdio-records-sync",
    "pstdio-relay",
    "@pstdio/sdk",
    "pstdio-api-contracts",
    "pstdio-api-runtime-host",
    "pstdio-db",
    "pstdio-extensions",
    "pstdio-logging",
    "pstdio-paths",
    "pstdio-storage",
    "pstdio-wt",
    "base-themes",
    "pstdio-terminal",
    "planner",
    "skills",
    "workbench-fixture",
    "pstdio-scripts",
  ],
  pstdio: [
    "pstdio-api-contracts",
    "pstdio-diagnostics",
    "pstdio-extensions",
    "@pstdio/sdk",
    "pstdio-api",
    "pstdio-logging",
    "pstdio-paths",
  ],
  "@pstdio/ui": ["@pstdio/canvas", "@pstdio/sdk", "pstdio-api-contracts", "pstdio-file-types", "pstdio-theme"],
  "pstdio-dashboard": [
    "@pstdio/canvas",
    "@pstdio/sdk",
    "@pstdio/ui",
    "pstdio-api-contracts",
    "pstdio-extensions",
    "pstdio-sync",
    "pstdio-legacy-import",
  ],
  // e2e also declares the extensions it installs at runtime and the dashboard it serves,
  // so changing one marks e2e as affected.
  e2e: [
    "agent-quotas",
    "github",
    "workspaces",
    "@pstdio/ui",
    "@pstdio/sdk",
    "pstdio",
    "pstdio-api",
    "pstdio-api-contracts",
    "pstdio-db",
    "pstdio-diagnostics",
    "pstdio-extensions",
    "pstdio-sync",
    "pstdio-sync-contracts",
    "pstdio-wt",
    "pstdio-relay",
    "canvas",
    "harness-claude-code",
    "harness-codex",
    "harness-open-code",
    "harness-pi",
    "local-example",
    "artifacts",
    "home",
    "session-browser",
    "pstdio-terminal",
    "base-themes",
    "pstdio-dashboard",
    "notes",
    "cloud",
    "performance",
    "planner",
    "skills",
    "pstdio-skill-browser",
    "workbench-fixture",
    "pstdio-benchmarks",
    "storage-scale-fixture",
    "pstdio-scripts",
    "pstdio-legacy-import",
  ],
  "canvas-tests": ["@pstdio/ui", "pstdio-dashboard", "pstdio-scripts"],
  "pstdio-scripts": [
    "channels",
    "channel-slack",
    "@pstdio/sdk",
    "pstdio-api-contracts",
    "pstdio-extensions",
    "pstdio-benchmarks",
  ],
  "@pstdio/desktop": [
    "@pstdio/canvas",
    "@pstdio/ui",
    "pstdio",
    "pstdio-api-contracts",
    "pstdio-diagnostics",
    "pstdio-logging",
    "pstdio-paths",
    "workbench-fixture",
    "home",
    "session-browser",
    "performance",
    "pstdio-terminal",
    "pstdio-scripts",
  ],
  "@pstdio/landing-page": ["@pstdio/canvas", "@pstdio/ui"],
  "design-studies": ["@pstdio/canvas", "@pstdio/ui"],
};

// Extensions may only consume the public authoring surface.
export const EXTENSION_ALLOWED_DEPS = ["@pstdio/sdk", "@pstdio/ui"];

// Specifiers a package's sources must never reference or declare.
export const FORBIDDEN_SPECIFIERS: Record<string, string[]> = {
  "@pstdio/ui": ["@tanstack/react-router", "@tanstack/react-query"],
};

// Generated packaging glue that intentionally reaches across package roots.
export const RELATIVE_ESCAPE_ALLOWLIST = ["packages/pstdio/src/_embed-manifest.generated.ts"];

// Folders inside a package that must not reference a specifier, including subpaths and type imports.
export const FORBIDDEN_FOLDER_SPECIFIERS: Record<string, { folder: string; specifiers: string[]; rule: string }> = {
  "pstdio-dashboard": {
    folder: "src/workbench/model",
    specifiers: [
      "@pstdio/ui",
      "@pstdio/ui-core",
      "@chakra-ui/react",
      "@pstdio/sdk/extensions/react",
      "react",
      "react-dom",
    ],
    rule: "workbench core must not import",
  },
};

// Each private export names one explicit entry point. Keep package limits exact.
// Adding an owned module needs an architecture change. Removing an entry lowers the limit.
export const DEFAULT_PRIVATE_EXPORT_LIMIT = 2;
export const PRIVATE_EXPORT_LIMITS: Record<string, number> = {
  // These are ownership boundaries, not file-level escape hatches.
  // Operator API, token verification and isolated service fixtures.
  "pstdio-account-manager": 3,
  // Root, records, text, relay, encryption, presence and append-only logs.
  "pstdio-sync": 7,
  // ADR0177: supported facade, SQLite core/provider, and legacy fixture entry.
  "pstdio-db": 4,
  // Legacy runtime, fixtures, frozen workload adapter, engine assets, and private memory test helpers.
  "pstdio-legacy-import": 5,
  // ADR0147 adds the pure compiled input inspector alongside app and runtime routes.
  "pstdio-api": 4,
  // Contracts, private selected-version host types, and shared runtime-neutral test helpers.
  "pstdio-api-contracts": 8,
  // Engine plus browser-safe position, query-shape and local-observation modules.
  "pstdio-records": 4,
  // ADR0147 owns six preparation transport, worker, cache and pure revision-input modules.
  "pstdio-extensions": 18,
};

// These edges support test infrastructure, never packaged runtime imports.
export const DEVELOPMENT_ONLY_WORKSPACE_DEPS: Record<string, string[]> = {
  "pstdio-legacy-import": ["@pstdio/sdk"],
  "pstdio-api": ["pstdio-scripts", "pstdio-relay"],
  "pstdio-extensions": ["pstdio-legacy-import"],
  "pstdio-dashboard": ["pstdio-legacy-import"],
  "pstdio-scripts": ["channels", "channel-slack", "@pstdio/sdk"],
  "@pstdio/desktop": ["pstdio-terminal"],
};
