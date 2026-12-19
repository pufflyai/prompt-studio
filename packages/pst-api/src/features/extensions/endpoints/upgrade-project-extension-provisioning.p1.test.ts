import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { workspaceEvents } from "pstdio-api-contracts/extension-kernel";
import type { AppBindings } from "../../../types";
import { upgradeProjectExtensionHandler, upgradeProjectExtensionRoute } from "./upgrade-project-extension";

const legacyGitRef = `https://github.com/pufflyai/prompt-studio@${"0".repeat(40)}#extensions/notes`;

const requestUpgrade = async (input: {
  before?: "skills" | "hook" | "missing";
  enabledAfter?: boolean;
  after?: "skills" | "hook";
  enabled?: boolean;
  changed?: boolean;
  replacedDuringUpgrade?: boolean;
  sourceKind?: "git" | "registry" | "local_path";
  sourceRef?: string;
  incompatibleSource?: boolean;
  workspaceGate?: Promise<void>;
  staleRuntime?: boolean;
  retryActivation?: boolean;
  alreadyRegistered?: boolean;
  previousHashWasMissing?: boolean;
  missingRuntime?: boolean;
  repoOverride?: boolean;
  workspaceSetupFails?: boolean;
}) => {
  let provisions = 0;
  let reads = 0;
  let upgraded = input.alreadyRegistered ?? false;
  let readinessChecks = 0;
  let runtimeRecovered = false;
  let availabilityChecks = 0;
  const installedSource = {
    id: "source",
    install_name: "notes",
    extension_id: "test.notes",
    name: "notes",
    display_name: "Notes",
    version: "2.0.0",
    source_path: "/extensions/notes",
    source_kind: input.sourceKind ?? "registry",
    source_ref: input.sourceRef ?? null,
    source_hash: "hash",
    status: "loaded",
    manifest_json: input.incompatibleSource ? { enginesPstdio: "^0.0.9" } : {},
    last_loaded_at: null,
    last_error_json: null,
  };
  let activation: { value: unknown } | null = null;
  if (input.alreadyRegistered || input.previousHashWasMissing) {
    activation = {
      value: {
        operation: crypto.randomUUID(),
        stage: "preparing",
        source: JSON.stringify([
          installedSource.id,
          installedSource.source_path,
          input.previousHashWasMissing ? null : "previous-hash",
          installedSource.source_ref,
        ]),
        workspaceRefresh: true,
      },
    };
  }
  const instance = {
    id: "instance",
    scope_id: "project",
    scope_type: "project",
    installed_extension_id: "source",
    enabled: input.enabled ?? true,
    config_json: {},
  };
  const current = () => ({
    instance: { ...instance, enabled: upgraded ? (input.enabledAfter ?? instance.enabled) : instance.enabled },
    installedSource:
      upgraded && input.replacedDuringUpgrade ? { ...installedSource, source_hash: "replacement" } : installedSource,
  });
  const override = {
    instance: { ...instance, id: "local", enabled: true },
    installedSource: {
      ...installedSource,
      id: "local",
      source_path: "/project/.pstdio/extensions/notes",
      version: "1.0.0",
    },
  };
  const app = new OpenAPIHono<AppBindings>();
  app.openapi(
    upgradeProjectExtensionRoute,
    upgradeProjectExtensionHandler({
      preferencesDBService: {
        get: async () => activation,
        set: async ({ value }: { value: unknown }) => {
          activation = { value };
          return activation;
        },
        remove: async () => {
          activation = null;
          return true;
        },
      },
      extensionService: {
        getProjectExtensionInstance: async () => current(),
      },
      extensionUpgradeService: {
        upgrade: async () => {
          if (upgraded) throw new Error("This extension is already up to date.");
          upgraded = true;
          return { instance, installedSource, changed: input.changed ?? true };
        },
        canUpgrade: async () => {
          availabilityChecks++;
          return true;
        },
      },
      extensionRuntimeCatalog: {
        readPublishedSnapshot: () => null,
        latestLoadError: () => undefined,
        invalidate: () => {},
        ensureReady: async () => {
          readinessChecks++;
          return {
            stale:
              input.staleRuntime && !runtimeRecovered
                ? {
                    code: "extension_runtime_load_failed",
                    message: "Extension storage indexes could not be installed.",
                  }
                : null,
            enabledSources: input.repoOverride ? [current(), override] : [current()],
            runtime: {
              diagnostics: input.repoOverride
                ? [
                    {
                      extensionId: installedSource.extension_id,
                      severity: "warning",
                      code: "extension_overridden_by_local",
                      metadata: { packagePath: installedSource.source_path },
                    },
                  ]
                : [],
              extensions: input.missingRuntime
                ? []
                : [
                    {
                      id: installedSource.extension_id,
                      version: input.repoOverride ? override.installedSource.version : installedSource.version,
                      sourcePath: `${input.repoOverride ? override.installedSource.source_path : installedSource.source_path}/extension.ts`,
                    },
                  ],
            },
          };
        },
        getSourcesRuntime: async () => {
          const contribution = reads++ === 0 ? input.before : input.after;
          return {
            extensions: contribution === "missing" ? [] : [{}],
            diagnostics: [],
            skills: contribution === "skills" ? [{}] : [],
            hooks: contribution === "hook" ? [{ eventId: workspaceEvents.provision.id }] : [],
          };
        },
      },
      workspaceService: {
        list: async () => {
          provisions++;
          await input.workspaceGate;
          if (input.workspaceSetupFails && provisions > 1)
            return [
              { execution_kind: "local", provider_state: "ready", root_path: "/project", setup_error: "Setup failed" },
            ];
          return [];
        },
      },
    } as never),
  );
  const response = await app.request("/projects/project/extensions/instance/upgrade", { method: "POST" });
  if (input.staleRuntime || input.missingRuntime) {
    expect(response.status).toBe(400);
    const failure = await response.json();
    expect(failure).toMatchObject({ code: "extension_runtime_load_failed" });
    if (input.staleRuntime) expect(failure.error).toContain("Extension storage indexes could not be installed.");
    expect(activation).not.toBeNull();
    if (input.retryActivation) {
      expect(provisions).toBe(0);
      const checks = readinessChecks;
      runtimeRecovered = true;
      const retried = await app.request("/projects/project/extensions/instance/upgrade", { method: "POST" });
      expect(retried.status).toBe(200);
      expect(await retried.json()).toMatchObject({ changed: false });
      expect(readinessChecks).toBe(checks + 1);
    }
    return provisions;
  }
  expect(response.status).toBe(200);
  if (input.workspaceSetupFails) expect(activation).not.toBeNull();
  expect(availabilityChecks).toBe(input.replacedDuringUpgrade ? 1 : 0);
  const result = await response.json();
  expect(result.extension.canUpgrade).toBe(input.replacedDuringUpgrade ?? false);
  if (input.previousHashWasMissing && !input.alreadyRegistered) expect(result.changed).toBe(true);
  return provisions;
};

test("does not prepare every workspace for an upgrade with no workspace contributions", async () => {
  expect(await requestUpgrade({})).toBe(0);
});
test("refreshes workspace files when an upgrade adds skills or removes existing skills", async () => {
  expect(await requestUpgrade({ after: "skills" })).toBe(2);
  expect(await requestUpgrade({ before: "skills" })).toBe(2);
});
test("refreshes workspaces when an upgraded extension provides a setup hook", async () => {
  expect(await requestUpgrade({ after: "hook" })).toBe(2);
});
test("does not prepare workspaces for an unchanged or disabled extension", async () => {
  expect(await requestUpgrade({ before: "skills", enabled: false })).toBe(0);
  expect(await requestUpgrade({ before: "skills", changed: false })).toBe(0);
});

test("repairs skills when the previous source could not be read or was enabled during installation", async () => {
  expect(await requestUpgrade({ before: "missing" })).toBe(2);
  expect(await requestUpgrade({ enabled: false, enabledAfter: true })).toBe(2);
  expect(await requestUpgrade({ before: "skills", enabledAfter: false })).toBe(0);
});

test("acknowledges the installed Git release immediately and checks availability for a concurrent replacement", async () => {
  await requestUpgrade({ sourceKind: "git" });
  await requestUpgrade({ sourceKind: "git", replacedDuringUpgrade: true });
});

test("returns the installed version while workspace provisioning is still in progress", async () => {
  const gate = Promise.withResolvers<void>();
  const upgrade = requestUpgrade({ before: "skills", workspaceGate: gate.promise });
  try {
    expect(await Promise.race([upgrade, Bun.sleep(400).then(() => "still waiting")])).toBe(1);
  } finally {
    gate.resolve();
    await upgrade;
  }
});

test("reports a registered source that fails runtime activation and rechecks an unchanged retry", async () => {
  expect(await requestUpgrade({ after: "skills", staleRuntime: true, retryActivation: true })).toBe(2);
  expect(await requestUpgrade({ changed: false, staleRuntime: true })).toBe(0);
});

test("can reconcile an already registered release on the first request after a restart", async () => {
  expect(await requestUpgrade({ alreadyRegistered: true, sourceKind: "git" })).toBe(2);
});

test("still applies an upgrade when discovery only filled the installed source's missing hash", async () => {
  expect(
    await requestUpgrade({
      previousHashWasMissing: true,
      sourceKind: "git",
      sourceRef: legacyGitRef,
      incompatibleSource: true,
    }),
  ).toBe(0);
});

test("can reconcile an interrupted workspace upgrade of an older local installation with no hash", async () => {
  expect(
    await requestUpgrade({ alreadyRegistered: true, previousHashWasMissing: true, sourceKind: "local_path" }),
  ).toBe(2);
});

test("can reconcile an interrupted compatible Git upgrade that kept the previous ref", async () => {
  expect(
    await requestUpgrade({
      alreadyRegistered: true,
      previousHashWasMissing: true,
      sourceKind: "git",
      sourceRef: legacyGitRef,
    }),
  ).toBe(2);
});

test("keeps a registered recovery visible when a cold runtime could not load its source", async () => {
  expect(await requestUpgrade({ alreadyRegistered: true, sourceKind: "git", missingRuntime: true })).toBe(0);
});

test("keeps a repo-local override selected when its shadowed installed release upgrades", async () => {
  expect(await requestUpgrade({ repoOverride: true })).toBe(0);
});

test("keeps the registered upgrade retryable after a workspace setup error", async () => {
  expect(await requestUpgrade({ after: "skills", workspaceSetupFails: true })).toBe(2);
});
