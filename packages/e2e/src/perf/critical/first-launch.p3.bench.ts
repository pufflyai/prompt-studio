import { strict as assert } from "node:assert";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { desktopBudgets } from "pst-benchmarks";
import { runScenario } from "pst-benchmarks/writer";
import { afterPaint, desktopWorkload } from "./desktop-lifecycle";
import { request, selectProject } from "./desktop-project";

await runScenario("B1", (capture) =>
  desktopWorkload(capture, async (context) => {
    const app = await context.launch();
    const lifecycle = app.browser
      .contexts()[0]!
      .pages()
      .find((page) => page.url() === "pstdio://lifecycle/index.html");
    assert(lifecycle, "Startup window missing");
    const painted = await lifecycle.evaluate(() => {
      const paint = performance.getEntriesByName("first-contentful-paint")[0];
      return paint ? performance.timeOrigin + paint.startTime : undefined;
    });
    const budgets = desktopBudgets();
    // ADR 0037: Chromium can omit paint timing on Linux. Keep measuring the
    // remaining phases. capture.finish() still fails for the missing window metric.
    if (painted === undefined) capture.detail("missing-paint", "Startup window did not report first contentful paint");
    else capture.record("window", painted - (performance.timeOrigin + app.startedAt), budgets.startupWindowMs);
    capture.record("shell", performance.now() - app.startedAt, budgets.coldStartMs);
    const projects = await request(app.runtime, "/projects");
    assert.equal(projects.length, 0, "First launch must begin with an empty home");
    const folder = join(context.home, "first-project");
    mkdirSync(folder);
    const project = await request(app.runtime, "/projects", {
      name: "First project",
      initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
    });
    assert.equal(project.extension_warnings?.length ?? 0, 0, "Default tools failed to initialize");
    capture.detail(
      "boundary",
      "Empty-home launch through authenticated API, first-project default-tool initialization, selected Home content and completed first native interaction; no prewarm. The user-approved 5s usable target applies on all three benchmark platforms.",
    );
    const before = await app.page.evaluate(() => performance.now());
    await selectProject(app.page, project.name);
    await expect(app.page.frameLocator('iframe[title="Home"]').getByTestId("start-page")).toBeVisible();
    capture.record("first-interaction", (await afterPaint(app.page)) - before);
    capture.record("usable", performance.now() - app.startedAt);
    // Harvest existing phase logs after timing the complete cold journey.
    // Keep only timings and public phase/extension names, never request payloads.
    try {
      let invalidLines = 0;
      const phases = readFileSync(join(context.home, "logs.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .flatMap((line) => {
          try {
            return [JSON.parse(line) as Record<string, unknown>];
          } catch {
            invalidLines++;
            return [];
          }
        })
        .filter((event) => ["runtime.startup.phase", "runtime.setup.phase"].includes(String(event.event)))
        .map((event) =>
          Object.fromEntries(
            ["time", "event", "phase", "state", "elapsedMs", "duration_ms", "task", "extension"]
              .filter((key) => event[key] !== undefined)
              .map((key) => [key, event[key]]),
          ),
        );
      capture.detail("startup-phases", phases);
      if (invalidLines) capture.detail("startup-phase-log-errors", { invalidLines });
    } catch (error) {
      capture.detail("startup-phases-unavailable", String(error));
    }
  }),
);
