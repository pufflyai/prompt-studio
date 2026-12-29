import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect } from "@playwright/test";
import { local049UpgradeLimitMs } from "pst-scripts/testing";
import { test as packaged } from "../../testing/packaged-fixture";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  type PackagedApp,
  runPackagedCli,
  waitForExit,
} from "../packaged-app-helpers";
import { openPackagedProject } from "../packaged-project-helpers";

const fixture = resolve(import.meta.dirname, "../../../../../packages/e2e/src/packaged/desktop-upgrade.fixture.ts");
const test = packaged.extend<{ upgradeHome: string }>({
  upgradeHome: [
    async ({ packagedResources: _resources }, use) => {
      const home = createPackagedHome();
      mkdirSync(resolve(home, "backup"));
      execFileSync("bun", [fixture, "seed", resolve(home, "backup")], { stdio: "inherit" });
      await use(home);
    },
    { timeout: 300_000 },
  ],
});

test.describe("history", () => {
  test("completes the upgrade, opens the project and persists an edit within the upgrade budget", async ({
    upgradeHome,
  }, info) => {
    // The measurement may use the whole upgrade limit; closing and verifying the fixture follow it.
    test.setTimeout(local049UpgradeLimitMs + 60_000);
    let app: PackagedApp | undefined;
    const converted = resolve(upgradeHome, "converted");
    const ready = resolve(converted, "ready");
    try {
      const started = performance.now();
      let elapsedMs: number | undefined;
      const opened = await test
        .step("Launch, open the existing project and save an edit", async () => {
          // Offline conversion is part of the same end-to-end upgrade budget.
          const cli = resolve(import.meta.dirname, "../../../../../packages/pst-api/scripts/migrate-backup.ts");
          execFileSync("bun", [cli, "upgrade", resolve(upgradeHome, "backup"), converted], {
            stdio: "inherit",
            timeout: local049UpgradeLimitMs,
          });
          const opened = await launchPackagedApp(ready, { PSTDIO_DEFAULT_EXTENSIONS: "[]" });
          app = opened;
          await openPackagedProject(opened.page, { id: "upgrade-repro", name: "Upgrade fixture" });
          const name = await opened.page.evaluate(async () => {
            const headers = {
              "content-type": "application/json",
              authorization: `Bearer ${localStorage.getItem("pstdio.browserSession")}`,
            };
            const path = "/v1/projects/upgrade-repro";
            const write = await fetch(path, {
              method: "PATCH",
              headers,
              body: JSON.stringify({ name: "Verified upgrade" }),
            });
            if (!write.ok) throw new Error(`Project edit returned HTTP ${write.status}`);
            const read = await fetch(path, { headers });
            if (!read.ok) throw new Error(`Project read returned HTTP ${read.status}`);
            return (await read.json()).name;
          });
          expect(name).toBe("Verified upgrade");
          elapsedMs = performance.now() - started;
          return opened;
        })
        .finally(() =>
          info.attach("upgrade-to-usable-project.json", {
            body: JSON.stringify({
              profile: "history",
              completed: elapsedMs !== undefined,
              elapsedMs: elapsedMs ?? performance.now() - started,
              limitMs: local049UpgradeLimitMs,
            }),
            contentType: "application/json",
          }),
        );
      expect(elapsedMs).toBeLessThanOrEqual(local049UpgradeLimitMs);
      await opened.finishTrace();
      expect((await runPackagedCli(ready, ["close"])).exitCode).toBe(0);
      await waitForExit(opened.child);
      await disposePackagedApp(opened);
      app = undefined;
      execFileSync("bun", [fixture, "verify", ready], { stdio: "inherit" });
    } finally {
      if (app) await disposePackagedApp(app);
    }
  });
});
