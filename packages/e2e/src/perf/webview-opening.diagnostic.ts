// PS-1478: production Electron, typical and fixed synthetic-large views. No retries.
// Supply PSTDIO_DESKTOP_EXECUTABLE and its matching E2E_PACKAGED_BINARY_PATH.
// WEBVIEW_OPEN_BASELINE=1 records baseline failures without qualifying the revision.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { selectProject, workbench } from "./critical/desktop-project";
import { launchMemoryDesktop, memoryRequest, prepareMemoryExtensions } from "./desktop-memory-app";
import { prepareOpeningFixture } from "./webview-opening-fixture";

type Paint = { kind: string; at: number; fresh: boolean; dataAt?: number; snapshot?: boolean };
const installRecorder = () => {
  const state = window as typeof window & { openingPaints: Paint[] };
  state.openingPaints = [];
  window.addEventListener("message", (event) => {
    if (!event.data?.openingPaint || typeof event.data.at !== "number") return;
    state.openingPaints.push({
      kind: event.data.openingPaint,
      at: event.data.at,
      fresh: event.data.fresh,
      dataAt: event.data.dataAt,
    });
  });
  const snapshots = new WeakSet<HTMLIFrameElement>();
  const observe = () => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[title="Previous view content"]')) {
      if (snapshots.has(frame)) continue;
      snapshots.add(frame);
      const kind = /Useful (typical|large) content/.exec(frame.srcdoc)?.[1];
      if (!kind) continue;
      frame.addEventListener(
        "load",
        () =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              state.openingPaints.push({
                kind,
                at: performance.timeOrigin + performance.now(),
                fresh: false,
                snapshot: true,
              });
            }),
          ),
        { once: true },
      );
    }
  };
  new MutationObserver(observe).observe(document, { subtree: true, childList: true });
  observe();
};
const executable = process.env.PSTDIO_DESKTOP_EXECUTABLE;
assert(executable, "PSTDIO_DESKTOP_EXECUTABLE must name the actual production Electron app");
const repo = resolve(import.meta.dirname, "../../../..");
const output = join(repo, "test-results", "webview-opening");
mkdirSync(output, { recursive: true });
const home = mkdtempSync(join(output, "home-"));
const signal = AbortSignal.timeout(10 * 60 * 1000);
const source = await prepareOpeningFixture(home);
const profile = await prepareMemoryExtensions(join(home, "default-sources"), signal, false);
const defaults = [...profile.sources, { installName: "opening-fixture", source }];
let app: Awaited<ReturnType<typeof launchMemoryDesktop>> | undefined;
const results: { kind: string; scenario: string; useful: number; fresh?: number; snapshot: boolean }[] = [];
const attach = async (browser: Browser) => {
  const context = browser.contexts()[0]!;
  await context.addInitScript(installRecorder);
  for (const page of context.pages()) await page.evaluate(installRecorder).catch(() => undefined);
};
const launch = async () => {
  app = await launchMemoryDesktop(executable, home, defaults, signal, () => {}, attach);
  return workbench(app.browser, app.runtime, signal);
};
const after = async (page: Page, kind: string, scenario: string, start: number, requireFresh: boolean) => {
  await page.waitForFunction(
    ({ kind, start }) =>
      (window as typeof window & { openingPaints?: Paint[] }).openingPaints?.some(
        (paint) => paint.kind === kind && paint.at >= start,
      ),
    { kind, start },
    { timeout: 30_000 },
  );
  if (requireFresh)
    await page.waitForFunction(
      ({ kind, start }) =>
        (window as typeof window & { openingPaints?: Paint[] }).openingPaints?.some(
          (paint) => paint.kind === kind && paint.at >= start && paint.fresh && (paint.dataAt ?? 0) >= start,
        ),
      { kind, start },
      { timeout: 30_000 },
    );
  const paints = await page.evaluate(
    ({ kind, start }) =>
      ((window as typeof window & { openingPaints?: Paint[] }).openingPaints ?? []).filter(
        (paint) => paint.kind === kind && paint.at >= start,
      ),
    { kind, start },
  );
  const useful = paints[0]!;
  const fresh = paints.find((paint) => paint.fresh && (paint.dataAt ?? 0) >= start);
  const result = {
    kind,
    scenario,
    useful: useful.at - start,
    fresh: fresh && fresh.at - start,
    snapshot: Boolean(useful.snapshot),
  };
  results.push(result);
  writeFileSync(
    join(output, "results.json"),
    JSON.stringify(
      {
        revision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(),
        baseline: process.env.WEBVIEW_OPEN_BASELINE === "1",
        results,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify(result));
};
const epoch = (page: Page) => page.evaluate(() => performance.timeOrigin + performance.now());
try {
  let page = await launch();
  const projectPath = join(home, "project");
  mkdirSync(projectPath);
  const project = await memoryRequest(app!.runtime, "/projects", {
    name: "Webview opening",
    initial_workspace: { provider_id: "pstdio.root", params: { path: projectPath } },
  });
  await selectProject(page, project.name);
  for (const kind of ["typical", "large"]) {
    const click = async () => {
      const start = await epoch(page);
      await page.getByRole("option", { name: `Opening ${kind}`, exact: true }).click();
      return start;
    };
    await after(page, kind, "first-click", await click(), true);
    // Leave the view, then re-show its retained iframe. A visible paint must be measured again.
    const alternate = kind === "large" ? "typical" : "large";
    await page.getByRole("option", { name: `Opening ${alternate}`, exact: true }).click();
    const reopen = await click();
    const frame = page.frames().find((frame) => frame.url().includes(`view.${kind}/`));
    assert(frame, "Retained webview frame must exist");
    await page.locator(`iframe[title="${kind}"]:visible`).waitFor();
    await frame.locator(`[data-opening-useful="${kind}"]`).waitFor({ state: "visible" });
    await frame.evaluate(
      (kind) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            parent.postMessage(
              { openingPaint: kind, fresh: false, at: performance.timeOrigin + performance.now() },
              "*",
            ),
          ),
        ),
      kind,
    );
    await after(page, kind, "reopen", reopen, false);
    const reload = await epoch(page);
    await page.reload();
    await after(page, kind, "reload", reload, true);
    // A real additional Electron window uses the same profile and saved project state.
    const popupPromise = app!.browser.contexts()[0]!.waitForEvent("page");
    await page.evaluate(
      (projectId) =>
        (
          window as unknown as { promptStudioDesktop: { openWindow(input: { projectId: string }): Promise<void> } }
        ).promptStudioDesktop.openWindow({ projectId }),
      project.id,
    );
    const popup = await popupPromise;
    await popup.waitForLoadState("domcontentloaded");
    await after(popup, kind, "new-window", await popup.evaluate(() => performance.timeOrigin), true);
    await popup.close();
    await app!.close();
    app = undefined;
    page = await launch();
    await after(page, kind, "restart", await page.evaluate(() => performance.timeOrigin), false);
    await selectProject(page, project.name);
  }
  const over = results.filter(
    (result) =>
      result.useful > 500 || (result.scenario === "reload" && (result.fresh ?? Number.POSITIVE_INFINITY) > 500),
  );
  if (process.env.WEBVIEW_OPEN_BASELINE !== "1")
    assert.equal(over.length, 0, `500 ms limit exceeded: ${JSON.stringify(over)}`);
} finally {
  await app?.close();
}
