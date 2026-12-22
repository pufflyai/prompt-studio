/** Layer map and package rules for verify-boundaries.ts. */
// Workspace-internal dependencies each package may declare. Additions here are
// intentional architecture changes — update the docs when this map changes.
export const ALLOWED_WORKSPACE_DEPS: Record<string, string[]> = {
  "@pstdio/canvas": [],
  canvas: ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "social-radar": ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "pst-service-telemetry": [],
  // The benchmark result writer is a dependency-free leaf. Packages declare it only as a development
  // dependency for their benchmark files.
  "pst-benchmarks": [],
  "pst-account-manager": ["pst-logging", "pst-sync-contracts", "pst-service-telemetry"],
  "pst-psx": ["pst-extensions"],
  "pst-relay": ["pst-account-manager", "pst-sync", "pst-sync-contracts", "pst-service-telemetry"],
  "pst-relay-monitoring": ["pst-relay", "pst-service-telemetry", "pst-sync", "pst-sync-contracts"],
  "pst-api-contracts": ["pst-sync-contracts"],
  "pst-diagnostics": ["pst-api-contracts"],
  "pst-sync-contracts": [],
  "pstdio-records": ["pst-sync-contracts"],
  "pstdio-records-sync": ["pstdio-records", "pst-sync", "pst-sync-contracts", "pst-relay"],
  "pstdio-legacy-import": [
    "@pstdio/sdk",
    "pst-diagnostics",
    "pst-api-contracts",
    "pst-paths",
    "pst-sync",
    "pst-sync-contracts",
    "pst-benchmarks",
    "storage-scale-fixture",
  ],
  "storage-scale-fixture": [],
  "pst-sync": ["pst-sync-contracts", "storage-scale-fixture"],
  "pst-file-types": [],
  "pst-theme": [],
  "pst-paths": [],
  "pst-logging": ["pst-paths"],
  "pst-db": ["pstdio-legacy-import", "pst-api-contracts", "pst-benchmarks", "storage-scale-fixture"],
  "pst-wt": ["pst-file-types"],
  "pst-storage": ["pst-paths", "pst-sync-contracts"],
  "@pstdio/sdk": ["pst-api-contracts", "pst-sync", "pst-sync-contracts", "pstdio-records"],
  "pst-extensions": [
    "@pstdio/sdk",
    "pst-sync-contracts",
    "pst-api-contracts",
    "pst-diagnostics",
    "pst-paths",
    "pst-theme",
    "pstdio-records",
    "pstdio-legacy-import",
  ],
  "pst-api-runtime-host": ["pst-api-contracts", "pst-extensions"],
  // pst-api also declares the extensions and fixtures its tests install from source,
  // so changing one marks pst-api as affected.
  "pst-api": [
    "pst-diagnostics",
    "github",
    "workspaces",
    "pst-sync",
    "pst-sync-contracts",
    "pstdio-records",
    "pstdio-records-sync",
    "pst-relay",
    "@pstdio/sdk",
    "pst-api-contracts",
    "pst-api-runtime-host",
    "pst-db",
    "pst-extensions",
    "pst-logging",
    "pst-paths",
    "pst-storage",
    "pst-wt",
    "base-themes",
    "pstdio-terminal",
    "planner",
    "skills",
    "workbench-fixture",
    "pst-scripts",
  ],
  pstdio: [
    "pst-api-contracts",
    "pst-diagnostics",
    "pst-extensions",
    "@pstdio/sdk",
    "pst-api",
    "pst-logging",
    "pst-paths",
  ],
  "@pstdio/ui": ["@pstdio/canvas", "@pstdio/sdk", "pst-api-contracts", "pst-file-types", "pst-theme"],
  "pst-dashboard": [
    "@pstdio/canvas",
    "@pstdio/sdk",
    "@pstdio/ui",
    "pst-api-contracts",
    "pst-extensions",
    "pst-sync",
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
    "pst-api",
    "pst-api-contracts",
    "pst-db",
    "pst-diagnostics",
    "pst-extensions",
    "pst-sync",
    "pst-sync-contracts",
    "pst-wt",
    "pst-relay",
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
    "pst-dashboard",
    "notes",
    "cloud",
    "performance",
    "planner",
    "skills",
    "pstdio-skill-browser",
    "workbench-fixture",
    "pst-benchmarks",
    "storage-scale-fixture",
    "pst-scripts",
    "pstdio-legacy-import",
  ],
  "canvas-tests": ["@pstdio/ui", "pst-dashboard", "pst-scripts"],
  "pst-scripts": ["channels", "channel-slack", "@pstdio/sdk", "pst-api-contracts", "pst-extensions", "pst-benchmarks"],
  "@pstdio/desktop": [
    "@pstdio/canvas",
    "@pstdio/ui",
    "pstdio",
    "pst-api-contracts",
    "pst-diagnostics",
    "pst-logging",
    "pst-paths",
    "workbench-fixture",
    "home",
    "session-browser",
    "performance",
    "pstdio-terminal",
    "pst-scripts",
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
  "pst-dashboard": {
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
  "pst-account-manager": 3,
  // Root, records, text, relay, encryption, presence and append-only logs.
  "pst-sync": 7,
  // ADR0177: supported facade, SQLite core/provider, and legacy fixture entry.
  "pst-db": 4,
  // Legacy runtime, fixtures, frozen workload adapter, engine assets, and private memory test helpers.
  "pstdio-legacy-import": 5,
  // ADR0147 adds the pure compiled input inspector alongside app and runtime routes.
  "pst-api": 4,
  // Contracts, private selected-version host types, and shared runtime-neutral test helpers.
  "pst-api-contracts": 8,
  // Engine plus browser-safe position, query-shape and local-observation modules.
  "pstdio-records": 4,
  // ADR0147 owns six preparation transport, worker, cache and pure revision-input modules.
  "pst-extensions": 18,
};

// These edges support test infrastructure, never packaged runtime imports.
export const DEVELOPMENT_ONLY_WORKSPACE_DEPS: Record<string, string[]> = {
  "pstdio-legacy-import": ["@pstdio/sdk"],
  "pst-api": ["pst-scripts", "pst-relay"],
  "pst-extensions": ["pstdio-legacy-import"],
  "pst-dashboard": ["pstdio-legacy-import"],
  "pst-scripts": ["channels", "channel-slack", "@pstdio/sdk"],
  "@pstdio/desktop": ["pstdio-terminal"],
};
