import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ALLOWED_WORKSPACE_DEPS } from "./boundary-rules";
import { verifyBoundaries } from "./verify-boundaries";

const dashboard = "packages/pst-dashboard";
const checkDashboard = (
  sources: Record<string, string>,
  exports: Record<string, string> = { "./testing": "./src/testing.ts" },
) => {
  const root = mkdtempSync(join(tmpdir(), "workbench-boundaries-"));
  const write = (relativePath: string, content: string) => {
    const file = join(root, relativePath);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  };
  try {
    write("package.json", JSON.stringify({ workspaces: [dashboard] }));
    write("bun.lock", JSON.stringify({ packages: {} }));
    write(
      `${dashboard}/package.json`,
      JSON.stringify({
        name: "pst-dashboard",
        private: true,
        exports,
        dependencies: Object.fromEntries(ALLOWED_WORKSPACE_DEPS["pst-dashboard"].map((name) => [name, "workspace:*"])),
      }),
    );
    for (const [file, source] of Object.entries(sources)) {
      write(`${dashboard}/src/${file}`, source);
    }
    return verifyBoundaries(root);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
};

test("Workbench cannot depend on dashboard product modules, shared code, or libraries", () => {
  const errors = checkDashboard({
    "workbench/shell/view.ts": [
      'import "@/modules/sessions";',
      'export * from "../../shared/command-params";',
      'const load = () => import("@/lib/preferences");',
      'import "../../../src/lib/preferences";',
      'import "@/../src/shared/command-params";',
      'import "../../workbench.tsx";',
      'import "@/workbench";',
      'import "../model";',
    ].join("\n"),
  });
  expect(errors).toHaveLength(7);
  for (const specifier of [
    "@/modules/sessions",
    "../../shared/command-params",
    "@/lib/preferences",
    "../../../src/lib/preferences",
    "@/../src/shared/command-params",
    "../../workbench.tsx",
    "@/workbench",
  ]) {
    expect(errors).toContain(`${dashboard}/src/workbench/shell/view.ts: workbench must not import "${specifier}"`);
  }
});

test("Workbench model cannot import UI packages or their subpaths", () => {
  const errors = checkDashboard({
    "workbench/model/selection.ts": [
      'import "@pstdio/ui";',
      'import "@pstdio/ui-core/geometry";',
      'import "@chakra-ui/react";',
      'import "react/jsx-runtime";',
      'import type { Ref } from "react";',
      'import "react-dom/server";',
      'import "@pstdio/sdk/extensions/react";',
    ].join("\n"),
    "workbench/model/runtime.mts": 'import "react";',
    "workbench/model/runtime.cts": 'const React = require("react");',
  });
  expect(errors).toHaveLength(9);
  for (const specifier of [
    "@pstdio/ui",
    "@pstdio/ui-core/geometry",
    "@chakra-ui/react",
    "react/jsx-runtime",
    "react",
    "react-dom/server",
    "@pstdio/sdk/extensions/react",
  ]) {
    expect(errors).toContain(
      `${dashboard}/src/workbench/model/selection.ts: workbench core must not import "${specifier}"`,
    );
  }
  expect(errors).toContain(`${dashboard}/src/workbench/model/runtime.mts: workbench core must not import "react"`);
  expect(errors).toContain(`${dashboard}/src/workbench/model/runtime.cts: workbench core must not import "react"`);
});

test("Workbench model implementation keeps presentation in the shell and renderers", () => {
  const errors = checkDashboard({
    "workbench/model/selection.ts": [
      'import "../public/react";',
      'export * from "@/workbench/renderers/tree/tree-navigator";',
      'import "../extension-host/contributions/kanban-renderer-contributions";',
      'import "./workbench-core";',
    ].join("\n"),
    "workbench/model/selection.p0.test.ts": 'import "../shell/keybindings/webview-keyboard-shortcuts";',
    "workbench/model/status.tsx": "export const Status = () => <span />;",
  });
  expect(errors).toHaveLength(4);
  for (const specifier of [
    "../public/react",
    "@/workbench/renderers/tree/tree-navigator",
    "../extension-host/contributions/kanban-renderer-contributions",
  ]) {
    expect(errors).toContain(
      `${dashboard}/src/workbench/model/selection.ts: workbench core must not import "${specifier}"`,
    );
  }
  expect(errors).toContain(`${dashboard}/src/workbench/model/status.tsx: place JSX in Workbench presentation code`);
});

test("dashboard modules reach Workbench through its public entry points", () => {
  const errors = checkDashboard({
    "modules/sessions/view.ts": [
      'import "@/workbench/public/index";',
      'import "../../workbench/public/react";',
      'import "../../workbench.tsx";',
      'import "../../workbench";',
      'import "@/workbench/model/operations";',
      'export * from "../../workbench/shell/layout";',
      'type Props = import("@/workbench/extension-host/views").Props;',
      'import "../../../src/workbench/persistence/state";',
    ].join("\n"),
  });
  expect(errors).toHaveLength(5);
  for (const specifier of [
    "../../workbench",
    "@/workbench/model/operations",
    "../../workbench/shell/layout",
    "@/workbench/extension-host/views",
    "../../../src/workbench/persistence/state",
  ]) {
    expect(errors).toContain(
      `${dashboard}/src/modules/sessions/view.ts: import Workbench through src/workbench/public/ ("${specifier}")`,
    );
  }
});

test("dashboard production source cannot depend on the cross-package test facade", () => {
  const file = "workbench/model/selection.ts";
  const errors = checkDashboard({
    [file]: 'import "pst-dashboard/testing";\nimport "../../testing";',
  });
  expect(errors).toHaveLength(2);
  for (const specifier of ["pst-dashboard/testing", "../../testing"]) {
    expect(errors).toContain(
      `${dashboard}/src/${file}: keep the dashboard test entry point out of source ("${specifier}")`,
    );
  }
});

test("a private package cannot expose an export pattern within its export limit", () => {
  expect(checkDashboard({}, { "./workbench-source/*": "./src/workbench/*" })).toEqual([
    `${dashboard}: private package export "./workbench-source/*" must name an explicit subpath`,
  ]);
});

test("the live SQLite package cannot load migration code or PostgreSQL drivers, even in tests", () => {
  const root = mkdtempSync(join(tmpdir(), "sqlite-boundaries-"));
  const packageDir = join(root, "packages/pst-db");
  try {
    mkdirSync(packageDir, { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces: ["packages/*"] }));
    writeFileSync(join(root, "bun.lock"), '{"packages":{}}');
    writeFileSync(
      join(packageDir, "package.json"),
      JSON.stringify({
        name: "pst-db",
        dependencies: { pg: "*", prior: "npm:@electric-sql/pglite@0.3.16" },
        devDependencies: { "pg-native": "*" },
        peerDependencies: { "@types/pg": "*" },
        optionalDependencies: { "@electric-sql/pglite-icu-full": "*", legacy: "file:../pst-db-migration" },
      }),
    );
    writeFileSync(
      join(packageDir, "check.p0.test.ts"),
      [
        'import type { Snapshot } from "pst-db-migration/tools";',
        'export * from "pg/lib";',
        'void import("@electric-sql/pglite/template");',
        'require("pglite-previous");',
        'import "../pst-db-migration/src/index";',
        'import "drizzle-orm/pg-core";',
        'import "drizzle-orm/pg-proxy";',
        'new Worker(new URL("../pst-db-migration/src/worker.ts", import.meta.url));',
        'new Worker("../pst-db-migration/src/other.ts");',
        'const example = `new Worker("../example.ts")`;',
        'new Worker(new URL("./sqlite.ts", import.meta.url));',
        'import "./node_modules/pg/lib";',
      ].join("\n"),
    );
    writeFileSync(join(packageDir, "worker.mjs"), 'import "drizzle-orm/pglite";');
    const errors = verifyBoundaries(root).join("\n");
    for (const dep of [
      "pg",
      "pg-native",
      "@electric-sql/pglite",
      "pst-db-migration",
      "@types/pg",
      "@electric-sql/pglite-icu-full",
    ])
      expect(errors).toContain(`declares forbidden dependency "${dep}"`);
    for (const specifier of [
      "pst-db-migration/tools",
      "pg/lib",
      "@electric-sql/pglite/template",
      "pglite-previous",
      "drizzle-orm/pglite",
      "drizzle-orm/pg-core",
      "drizzle-orm/pg-proxy",
      "./node_modules/pg/lib",
    ])
      expect(errors).toContain(`forbidden import "${specifier}"`);
    for (const file of ["index", "worker.ts", "other.ts"])
      expect(errors).toContain(`relative import escapes the package root ("../pst-db-migration/src/${file}")`);
    expect(errors).not.toContain("example.ts");
    expect(errors).not.toContain("sqlite.ts");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
