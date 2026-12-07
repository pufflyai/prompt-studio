/** Layer map and package rules for verify-boundaries.ts. */
// Workspace-internal dependencies each package may declare. Additions here are
// intentional architecture changes — update the docs when this map changes.
export const ALLOWED_WORKSPACE_DEPS: Record<string, string[]> = {
  "@pstdio/canvas": [],
  canvas: ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "social-radar": ["@pstdio/sdk", "@pstdio/ui", "@pstdio/canvas"],
  "relay-monitor": ["@pstdio/sdk", "@pstdio/ui"],
  "pstdio-service-telemetry": [],
  // The benchmark result writer is a dependency-free leaf. Packages declare it only as a development
  // dependency for their benchmark files.
  "pstdio-benchmarks": [],
  "pstdio-account-manager": ["pstdio-sync-contracts", "pstdio-service-telemetry"],
  "pstdio-psx": ["pstdio-extensions"],
  "pstdio-relay": ["pstdio-account-manager", "pstdio-sync", "pstdio-sync-contracts", "pstdio-service-telemetry"],
  "pstdio-relay-monitoring": ["pstdio-relay", "pstdio-service-telemetry", "pstdio-sync", "pstdio-sync-contracts"],
  "pstdio-api-contracts": ["pstdio-sync-contracts"],
  "pstdio-diagnostics": ["pstdio-api-contracts"],
  "pstdio-sync-contracts": [],
  "storage-scale-fixture": [],
  "pstdio-sync": ["pstdio-sync-contracts", "storage-scale-fixture"],
  "pstdio-file-types": [],
  "pstdio-theme": [],
  "@pstdio/ui-core": ["@pstdio/canvas", "base-themes", "pstdio-theme"],
  "pstdio-paths": [],
  "pstdio-logging": ["pstdio-paths"],
  "pstdio-db": [
    "@pstdio/sdk",
    "pstdio-diagnostics",
    "pstdio-api-contracts",
    "pstdio-paths",
    "pstdio-sync",
    "pstdio-sync-contracts",
    "pstdio-benchmarks",
    "storage-scale-fixture",
  ],
  "pstdio-scheduler": [],
  "pstdio-wt": ["pstdio-file-types"],
  "pstdio-storage": ["pstdio-paths", "pstdio-sync-contracts"],
  "@pstdio/sdk": ["pstdio-api-contracts", "pstdio-sync", "pstdio-sync-contracts"],
  "pstdio-extensions": ["@pstdio/sdk", "pstdio-api-contracts", "pstdio-diagnostics", "pstdio-paths", "pstdio-theme"],
  "pstdio-api-runtime-host": ["pstdio-api-contracts", "pstdio-extensions"],
  // pstdio-api also declares the extensions and fixtures its tests install from source,
  // so changing one marks pstdio-api as affected.
  "pstdio-api": [
    "pstdio-diagnostics",
    "github",
    "workspaces",
    "pstdio-sync",
    "pstdio-sync-contracts",
    "@pstdio/sdk",
    "pstdio-api-contracts",
    "pstdio-api-runtime-host",
    "pstdio-db",
    "pstdio-extensions",
    "pstdio-logging",
    "pstdio-paths",
    "pstdio-scheduler",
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
    "pstdio-wt",
  ],
  "@pstdio/ui": ["@pstdio/canvas", "@pstdio/sdk", "pstdio-api-contracts", "pstdio-file-types", "pstdio-theme"],
  "@pstdio/workbench": [
    "@pstdio/canvas",
    "@pstdio/sdk",
    "@pstdio/ui",
    "@pstdio/ui-core",
    "pstdio-api-contracts",
    "pstdio-extensions",
    "pstdio-sync-contracts",
    "pstdio-sync",
  ],
  "pstdio-dashboard": [
    "@pstdio/canvas",
    "@pstdio/sdk",
    "@pstdio/ui",
    "pstdio-api-contracts",
    "pstdio-extensions",
    "@pstdio/workbench",
  ],
  // The testbench also declares the extensions its tests load from source,
  // so changing one marks the testbench as affected.
  "pstdio-extension-testbench": [
    "@pstdio/sdk",
    "@pstdio/ui",
    "pstdio-api-contracts",
    "pstdio-extensions",
    "@pstdio/workbench",
    "base-themes",
    "planner",
  ],
  // e2e also declares the extensions it installs at runtime and the dashboard it serves,
  // so changing one marks e2e as affected.
  e2e: [
    "agent-quotas",
    "github",
    "workspaces",
    "@pstdio/ui",
    "@pstdio/sdk",
    "@pstdio/workbench",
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
    "reports",
    "skills",
    "pstdio-skill-browser",
    "remote-workspaces",
    "workbench-fixture",
    "pstdio-benchmarks",
    "storage-scale-fixture",
    "pstdio-scripts",
  ],
  "canvas-tests": ["@pstdio/ui", "@pstdio/ui-core", "@pstdio/workbench", "pstdio-dashboard"],
  "pstdio-scripts": ["pstdio-api-contracts", "pstdio-extensions", "pstdio-benchmarks"],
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
  "design-studies": ["@pstdio/canvas", "@pstdio/ui", "@pstdio/ui-core"],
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
  "@pstdio/workbench": { folder: "src/core", specifiers: ["@pstdio/ui"], rule: "workbench core must not import" },
};

// Private packages expose their internals through export entries. Each entry is a way
// around the package's own API. Keep each limit exact; adding an owned module needs
// an explicit architecture change, and removing an entry lowers its limit.
export const DEFAULT_PRIVATE_EXPORT_LIMIT = 2;
export const PRIVATE_EXPORT_LIMITS: Record<string, number> = {
  // These are ownership boundaries, not file-level escape hatches.
  // Foundation, styles, independent renderer and engine entries, and the gallery theme preset (PS-1458).
  "@pstdio/ui-core": 23,
  // Operator API, token verification and isolated service fixtures.
  "pstdio-account-manager": 3,
  // Root, records, text, relay, encryption, presence and append-only logs.
  "pstdio-sync": 7,
  // ADR0147 adds the pure compiled input inspector alongside app and runtime routes.
  "pstdio-api": 4,
  "pstdio-api-contracts": 7,
  // ADR0147 owns six preparation transport, worker, cache and pure revision-input modules.
  "pstdio-extensions": 18,
};

// These edges support test infrastructure, never packaged runtime imports.
export const DEVELOPMENT_ONLY_WORKSPACE_DEPS: Record<string, string[]> = {
  "pstdio-db": ["@pstdio/sdk"],
  "pstdio-api": ["pstdio-scripts"],
  "@pstdio/desktop": ["pstdio-terminal"],
};
