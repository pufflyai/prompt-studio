import { expect } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { TeamExtensionPolicy } from "pst-sync-contracts";
import { AccountRequestError } from "../../services/account/account-errors";
import { createExtensionUpgradeService } from "../../services/extension-upgrade-service";
import { testProjectHome } from "../../test-utils/test-project-home";
import { listProjectExtensionInventory } from "./project-extension-inventory";
import { createTestExtensionSource } from "./test-utils/create-test-extension-source";

testProjectHome(
  "inventory separates required project choices from a source shared with a team project",
  async ({ root, open, mode }) => {
    const app = await open();
    try {
      const team = await app.deps.projectService.create({ name: "Team" });
      const personal = await app.deps.projectService.create({ name: "Personal" });
      const sourcePath = createTestExtensionSource({
        extensionApiMode: mode,
        root,
        name: "tools",
        installName: "restriction-tools",
        displayName: "Tools",
      });
      app.deps.extensionUpgradeService = createExtensionUpgradeService({
        extensionApiMode: mode,
        extensionService: app.deps.extensionService,
        workspaceService: app.deps.workspaceService,
        release: { source: "workspace", ref: "b".repeat(40), root },
      });
      const extensionId = "test.tools";
      for (const project of [team, personal])
        await app.deps.extensionService.enableInstalledSourceForProject({
          projectId: project.id,
          extensionId,
          sourcePath,
          installName: "restriction-tools",
          name: "tools",
          displayName: "Tools",
          manifest: {},
          sourceHash: "original",
          sourceKind: "git",
          sourceRef: `https://github.com/fixture/restriction-tools@${"a".repeat(40)}#extensions/tools`,
        });
      let policy: TeamExtensionPolicy[] = [
        {
          extensionId,
          selectionId: "required",
          required: {
            extensionId,
            selectionId: "required",
            name: "Tools",
            version: "1.0.0",
            revision: "a".repeat(64),
          },
        },
      ];
      let denied = false;
      app.deps.accountService.readCachedManagedProjectPolicy = async (projectId) => {
        if (projectId !== team.id) return [];
        if (denied) throw new AccountRequestError("Connect to Cloud");
        return policy;
      };
      const inventory = async (projectId: string) => {
        const result = await listProjectExtensionInventory(app.deps, projectId);
        return result.extensions.find((row) => row.extensionId === extensionId)!;
      };
      expect(await inventory(team.id)).toMatchObject({
        choiceRestriction: "team-managed",
        sourceRestriction: "team-managed",
        canUpgrade: false,
      });
      const personalRow = await inventory(personal.id);
      expect(personalRow).toMatchObject({ sourceRestriction: "team-managed", canUpgrade: false });
      expect(personalRow).not.toHaveProperty("choiceRestriction");
      await app.deps.extensionService.setProjectExtensionEnabled(personalRow.id, false);
      denied = true;
      expect(await inventory(personal.id)).toMatchObject({ sourceRestriction: "policy-unavailable", enabled: false });
      denied = false;
      policy = [{ extensionId, selectionId: "released", required: null }];
      const released = await inventory(team.id);
      expect(released).not.toHaveProperty("choiceRestriction");
      expect(released).not.toHaveProperty("sourceRestriction");
      expect(released.canUpgrade).toBe(false);
    } finally {
      await app.close();
    }
  },
);

testProjectHome(
  "each inventory reads one catalog for all upgrade decisions, alternatives and marketplace entries",
  async ({ root, open, mode }) => {
    const app = await open();
    try {
      const project = await app.deps.projectService.create({ name: "Catalog snapshot" });
      app.deps.accountService.readCachedManagedProjectPolicy = async () => [];
      const entries = ["first", "second"].map((name) => ({
        installName: name,
        extensionId: `test.${name}`,
        displayName: name,
        description: name,
        default: false,
        origin: {
          kind: "registry" as const,
          url: "https://example.test",
          path: `test.${name}`,
          ref: "psx:https://example.test",
        },
      }));
      for (const entry of entries) {
        const sourcePath = createTestExtensionSource({
          extensionApiMode: mode,
          root,
          name: entry.installName,
          installName: entry.installName,
          displayName: entry.displayName,
        });
        await mkdir(join(sourcePath, ".git"));
        await app.deps.extensionService.enableInstalledSourceForProject({
          projectId: project.id,
          extensionId: entry.extensionId,
          sourcePath,
          installName: entry.installName,
          name: entry.installName,
          displayName: entry.displayName,
          manifest: {},
          sourceHash: "original",
          sourceKind: "local_path",
          sourceRef: null,
        });
      }
      let reads = 0;
      app.deps.extensionUpgradeService = createExtensionUpgradeService({
        extensionApiMode: mode,
        extensionService: app.deps.extensionService,
        workspaceService: app.deps.workspaceService,
        release: { source: "workspace", ref: "b".repeat(40), root },
      });
      app.deps.extensionUpgradeService.getCatalog = async () => {
        if (++reads > 1) throw new Error("PSX unavailable");
        return { version: 1, extensions: entries };
      };
      const listing = await listProjectExtensionInventory(app.deps, project.id, undefined, true);
      expect(listing.marketplace.map(({ extensionId }) => extensionId)).toEqual(["test.first", "test.second"]);
      for (const entry of entries)
        expect(
          listing.extensions.find(({ extensionId }) => extensionId === entry.extensionId)?.hasPublishedAlternative,
        ).toBe(true);
      expect(reads).toBe(1);
      const unavailable = await listProjectExtensionInventory(app.deps, project.id, undefined, true);
      expect(unavailable.marketplaceError).toBe("PSX unavailable");
      expect(unavailable.marketplace).toEqual([]);
      expect(unavailable.extensions.map(({ id }) => id)).toEqual(listing.extensions.map(({ id }) => id));
      expect(reads).toBe(2);
    } finally {
      await app.close();
    }
  },
);
