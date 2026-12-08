import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ALLOWED_WORKSPACE_DEPS } from "./boundary-rules";
import { verifyBoundaries } from "./verify-boundaries";

const dashboard = "packages/pstdio-dashboard";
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
        name: "pstdio-dashboard",
        private: true,
        exports,
        dependencies: Object.fromEntries(
          ALLOWED_WORKSPACE_DEPS["pstdio-dashboard"].map((name) => [name, "workspace:*"]),
        ),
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
      'import "../model";',
    ].join("\n"),
  });
  expect(errors).toHaveLength(3);
  for (const specifier of ["@/modules/sessions", "../../shared/command-params", "@/lib/preferences"]) {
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
    ].join("\n"),
  });
  expect(errors).toHaveLength(5);
  for (const specifier of [
    "@pstdio/ui",
    "@pstdio/ui-core/geometry",
    "@chakra-ui/react",
    "react/jsx-runtime",
    "react",
  ]) {
    expect(errors).toContain(
      `${dashboard}/src/workbench/model/selection.ts: workbench core must not import "${specifier}"`,
    );
  }
});

test("dashboard modules reach Workbench through its public entry points", () => {
  const errors = checkDashboard({
    "modules/sessions/view.ts": [
      'import "@/workbench/public/index";',
      'import "../../workbench/public/react";',
      'import "../../workbench";',
      'import "@/workbench/model/operations";',
      'export * from "../../workbench/shell/layout";',
      'type Props = import("@/workbench/extension-host/views").Props;',
    ].join("\n"),
  });
  expect(errors).toHaveLength(3);
  for (const specifier of [
    "@/workbench/model/operations",
    "../../workbench/shell/layout",
    "@/workbench/extension-host/views",
  ]) {
    expect(errors).toContain(
      `${dashboard}/src/modules/sessions/view.ts: import Workbench through src/workbench/public/ ("${specifier}")`,
    );
  }
});

test("a private package cannot expose an export pattern within its export limit", () => {
  expect(checkDashboard({}, { "./workbench-source/*": "./src/workbench/*" })).toEqual([
    `${dashboard}: private package export "./workbench-source/*" must name an explicit subpath`,
  ]);
});
