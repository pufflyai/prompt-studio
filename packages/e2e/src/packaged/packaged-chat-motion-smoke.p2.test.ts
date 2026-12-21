// Includes replay chunks, cached history, file navigation through reload and Back, and panel motion.
import { expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { e2eExtensions } from "../default-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { logTestPhase } from "../scripts/log-test-phase";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import {
  createPackagedStreamingSession,
  expectPackagedPanelMotion,
  expectPackagedStreamingMotion,
} from "./packaged-motion-smoke";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();

for (const kind of ["streaming", "panels"] as const) {
  test(
    kind === "streaming"
      ? "retains streaming messages and cached history"
      : "animates panels and restores their resized dimensions after reopening",
    async () => {
      const startedAt = Date.now();
      const phase = (name: string) => logTestPhase(`Packaged chat motion: ${name} (${Date.now() - startedAt}ms)`);
      const root = mkdtempSync(join(tmpdir(), "pstdio-packaged-chat-motion-"));
      let child: ChildProcess | undefined;
      let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
      try {
        const startingRuntime = startPackagedServe(root, {
          PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("workbench-fixture", "pstdio-session-browser"),
        }).then((runtime) => {
          child = runtime.child;
          return runtime;
        });
        const openingPage = chromium.launch(PACKAGED_DASHBOARD_BROWSER).then((opened) => {
          browser = opened;
          return opened.newPage();
        });
        const creatingProject = startingRuntime.then(async (started) => {
          phase("runtime ready");
          const headers = runtimeAuthorization(started.descriptor);
          const folder = join(root, "chat-project");
          mkdirSync(folder);
          const projectResponse = await fetch(`${started.baseUrl}/v1/projects`, {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify(
              folderProjectInput({ name: "Chat motion", agents: ["pstdio.workbench-fixture.harness.fake"] }, folder),
            ),
          });
          expect(projectResponse.ok).toBe(true);
          const project = (await projectResponse.json()) as { id: string };
          phase("project created");
          // A second conversation lets history checks switch away and reopen the retained replay.
          const [idleResponse, replaySessionId] = await Promise.all([
            fetch(`${started.baseUrl}/v1/sessions`, {
              method: "POST",
              headers: { ...headers, "content-type": "application/json" },
              body: JSON.stringify({
                project_id: project.id,
                title: "Idle connection",
                prompt: "First idle-session message",
                agent: "pstdio.workbench-fixture.harness.fake",
              }),
            }),
            kind === "streaming"
              ? createPackagedStreamingSession(started.baseUrl, project.id, headers)
              : Promise.resolve(""),
          ]);
          expect(idleResponse.ok).toBe(true);
          phase("second conversation created");
          return { started, headers, folder, project, replaySessionId };
        });
        const [projectSetup, browserSetup] = await Promise.allSettled([creatingProject, openingPage]);
        if (projectSetup.status === "rejected") throw projectSetup.reason;
        if (browserSetup.status === "rejected") throw browserSetup.reason;
        const { started, headers, folder, project, replaySessionId } = projectSetup.value;
        const page = browserSetup.value;
        await page.setExtraHTTPHeaders(headers);
        await page.addInitScript((projectId) => {
          localStorage.setItem("onboarding-complete", "true");
          localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
        }, project.id);
        await page.goto(`${started.baseUrl}/projects/${project.id}/sessions`);
        phase("dashboard opened");
        await page.getByRole("option", { name: "Sessions", exact: true }).click();
        await page.getByRole("option", { name: "Idle connection", exact: true }).click();
        await page.getByRole("button", { name: "Close Sessions", exact: true }).click();
        if (kind === "streaming") {
          await expectPackagedStreamingMotion(page, started.baseUrl, headers, folder, replaySessionId);
          phase("streaming and retained history checked");
        } else {
          await expectPackagedPanelMotion(page);
          phase("panel motion checked");
        }
      } finally {
        await browser?.close();
        if (child) await stopProcess(child);
        rmSync(root, { recursive: true, force: true });
      }
    },
    // Setup, streaming, retained history and both recovery paths exceed 30 s together.
    kind === "streaming" ? Math.max(PACKAGED_TEST_TIMEOUT, 60_000) : PACKAGED_TEST_TIMEOUT,
  );
}
