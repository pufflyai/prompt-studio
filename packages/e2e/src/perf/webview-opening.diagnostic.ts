// PS-1478: production Electron, typical and fixed synthetic-large views. No retries.
// Supply PSTDIO_DESKTOP_EXECUTABLE and its matching E2E_PACKAGED_BINARY_PATH.
// WEBVIEW_OPEN_BASELINE=1 records baseline failures without qualifying the revision.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, expect, type Page } from "@playwright/test";
import { selectProject, workbench } from "./critical/desktop-project";
import { memoryRequest, readMemoryRuntime } from "./desktop-memory-app";
import { launchOpeningDesktop } from "./webview-opening-desktop";
import { prepareOpeningFixture } from "./webview-opening-fixture";
import { prepareOpeningProfile } from "./webview-opening-profile";

type Paint = {
  kind: string;
  at: number;
  fresh: boolean;
  dataAt?: number;
  snapshot?: boolean;
  documentAt?: number;
  moduleAt?: number;
  componentAt?: number;
  hostDocumentAt?: number;
  resources?: { file: string; start: number; duration: number }[];
};
const installRecorder = () => {
  const state = window as typeof window & { openingPaints: Paint[]; openingRootObservedAt?: number };
  state.openingRootObservedAt = undefined;
  try {
    state.openingPaints = JSON.parse(sessionStorage.getItem("opening-paint-history") ?? "[]");
  } catch {
    state.openingPaints = [];
  }
  const remember = (paint: Paint) => {
    state.openingPaints.push({ ...paint, hostDocumentAt: performance.timeOrigin });
    state.openingPaints = state.openingPaints.slice(-100);
    sessionStorage.setItem("opening-paint-history", JSON.stringify(state.openingPaints));
  };
  window.addEventListener("message", (event) => {
    if (!event.data?.openingPaint || typeof event.data.at !== "number" || event.data.visible === false) return;
    const source = [...document.querySelectorAll("iframe")].find((frame) => frame.contentWindow === event.source);
    if (!source?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return;
    remember({
      kind: event.data.openingPaint,
      at: event.data.at,
      fresh: event.data.fresh,
      dataAt: event.data.dataAt,
      documentAt: event.data.documentAt,
      moduleAt: event.data.moduleAt,
      componentAt: event.data.componentAt,
      resources: event.data.resources,
    });
  });
  const timings: Array<{ event: string; at: number; duration?: number }> = [];
  Object.assign(state, { openingDetails: timings });
  const stamp = (event: string) => timings.push({ event, at: performance.timeOrigin + performance.now() });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (timings.length < 500) timings.push({ event: entry.entryType === "paint" ? entry.name : "longtask", at: performance.timeOrigin + entry.startTime, duration: entry.duration });
    }
  }).observe({entryTypes: ["longtask", "paint"]});
  const seen = new WeakSet<HTMLIFrameElement>();
  const snapshots = new WeakSet<HTMLIFrameElement>();
  const observe = () => {
    if (!state.openingRootObservedAt && document.querySelector("#root")?.firstChild)
      state.openingRootObservedAt = performance.timeOrigin + performance.now();
    for (const frame of document.getElementsByTagName("iframe")) {
      if ((frame.title === "typical" || frame.title === "large") && !seen.has(frame)) {
        seen.add(frame);
        stamp(frame.title + "-insert");
        frame.addEventListener("load", () => stamp(frame.title + "-load"));
      }
    }
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[title="Previous view content"]')) {
      if (snapshots.has(frame)) continue;
      snapshots.add(frame);
      stamp("snapshot-insert");
      frame.addEventListener("load", () => stamp("snapshot-load"), { once: true });
      const kind = /Useful (typical|large) content/.exec(frame.srcdoc)?.[1];
      if (!kind) continue;
      frame.addEventListener(
        "load",
        () =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (
                document.visibilityState !== "visible" ||
                !frame.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
              )
                return;
              remember({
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
// Keep the original ten-minute total, reserving its final five seconds for owned
// process cleanup. A work cutoff or unfinished cleanup fails the diagnostic.
const totalAllowanceMs = 10 * 60 * 1000;
const cleanupSignal = AbortSignal.timeout(totalAllowanceMs);
const signal = AbortSignal.timeout(totalAllowanceMs - 5_000);
const source = await prepareOpeningFixture(home);
const profile = await prepareOpeningProfile(home, signal);
const defaults = [...profile, { installName: "opening-fixture", source }];
let app: Awaited<ReturnType<typeof launchOpeningDesktop>> | undefined;
const results: { kind: string; scenario: string; useful: number; fresh?: number; snapshot: boolean }[] = [];
const browserErrors: { kind: string; message: string }[] = [];
const viewObservations: Record<string, unknown>[] = [];
const rememberError = (kind: string, message: string) => {
  browserErrors.push({ kind, message: message.replace(/[A-Za-z0-9_-]{32,}/g, "[redacted]") });
  if (browserErrors.length > 100) browserErrors.shift();
};
const attach = async (browser: Browser) => {
  const context = browser.contexts()[0]!;
  await context.addInitScript(installRecorder);
  // Native CI windows must be foreground presentations, including during runtime startup.
  const foreground = async (page: Page) => {
    page.on("pageerror", (error) => rememberError("page", error.message));
    page.on("response", (response) => {
      if (URL.parse(response.url())?.pathname.endsWith("/extensions/ui") && response.ok())
        void response
          .body()
          .then((body) => {
            const timing = response.request().timing();
            viewObservations.push({
              event: "extension.metadata.read",
              bytes: body.byteLength,
              start: timing.startTime,
              duration: timing.responseEnd,
              status: response.status(),
            });
          })
          .catch(() => undefined);
      if (!URL.parse(response.url())?.pathname.endsWith("/extensions/prewarm")) return;
      rememberError("prewarm-http", String(response.status()));
      if (response.ok())
        void response
          .json()
          .then((cost) => {
            if ([cost.workers, cost.workerRssBytes, cost.rssDelta].every(Number.isFinite))
              viewObservations.push({
                event: "extension.webview.prewarm",
                workers: cost.workers,
                workerRssBytes: cost.workerRssBytes,
                hostRssDelta: cost.rssDelta,
              });
          })
          .catch(() => undefined);
    });
    page.on("requestfailed", (request) => {
      if (URL.parse(request.url())?.pathname.endsWith("/extensions/prewarm"))
        rememberError("prewarm-request", request.failure()?.errorText ?? "failed");
    });
    page.on("console", (message) => {
      if (message.type() === "error") rememberError("console", message.text());
    });
    const focusWorkbench = () => {
      const runtime = readMemoryRuntime(home);
      if (runtime && URL.parse(page.url())?.origin === runtime.origin) void page.bringToFront().catch(() => undefined);
    };
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) focusWorkbench();
    });
    focusWorkbench();
  };
  context.on("page", (page) => {
    void foreground(page);
  });
  for (const page of context.pages()) {
    await foreground(page);
    const runtime = readMemoryRuntime(home);
    // Existing auxiliary Electron targets can have no execution context. Future
    // documents get the init script; only an already-loaded workbench needs it now.
    if (runtime && URL.parse(page.url())?.origin === runtime.origin)
      await page.evaluate(installRecorder).catch(() => undefined);
  }
};
const launch = async () => {
  app = await launchOpeningDesktop(executable, home, defaults, signal, cleanupSignal, () => {}, attach);
  const findPage = () =>
    app!.browser
      .contexts()[0]!
      .pages()
      .find((page) => URL.parse(page.url())?.origin === app!.runtime.origin);
  await expect.poll(findPage, { timeout: 30_000 }).toBeDefined();
  const page = findPage()!;
  // Initial profile setup can outlast the shared helper's assertion allowance.
  // Restart timestamps still start before launch and the recorder preserves earlier paints.
  await page.waitForFunction(() => Boolean(document.querySelector("#root")?.childNodes.length), undefined, {
    timeout: 30_000,
  });
  return workbench(app.browser, app.runtime, signal);
};
const after = async (page: Page, kind: string, scenario: string, start: number, requireFresh: boolean) => {
  const newDocument = ["reload", "new-window", "restart"].includes(scenario);
  await page.waitForFunction(
    ({ kind, start, newDocument }) =>
      (window as typeof window & { openingPaints?: Paint[] }).openingPaints?.some(
        (paint) => paint.kind === kind && paint.at >= start && (!newDocument || (paint.hostDocumentAt ?? 0) >= start),
      ),
    { kind, start, newDocument },
    { timeout: 30_000 },
  );
  if (requireFresh)
    await page.waitForFunction(
      ({ kind, start, newDocument }) =>
        (window as typeof window & { openingPaints?: Paint[] }).openingPaints?.some(
          (paint) =>
            paint.kind === kind &&
            paint.at >= start &&
            (!newDocument || (paint.hostDocumentAt ?? 0) >= start) &&
            paint.fresh &&
            (paint.dataAt ?? 0) >= start,
        ),
      { kind, start, newDocument },
      { timeout: 30_000 },
    );
  const paints = await page.evaluate(
    ({ kind, start, newDocument }) =>
      ((window as typeof window & { openingPaints?: Paint[] }).openingPaints ?? []).filter(
        (paint) => paint.kind === kind && paint.at >= start && (!newDocument || (paint.hostDocumentAt ?? 0) >= start),
      ),
    { kind, start, newDocument },
  );
  const useful = paints[0]!;
  const fresh = paints.find((paint) => paint.fresh && (paint.dataAt ?? 0) >= start);
  const result = {
    kind,
    scenario,
    start,
    useful: useful.at - start,
    fresh: fresh && fresh.at - start,
    snapshot: Boolean(useful.snapshot),
    resources: (fresh ?? useful).resources,
    host: await page.evaluate((kind) => {
      const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const at = (time: number) => (time ? performance.timeOrigin + time : undefined);
      return {
        details: (window as typeof window & { openingDetails?: unknown }).openingDetails,
        document: performance.timeOrigin,
        rootObserved: (window as typeof window & { openingRootObservedAt?: number }).openingRootObservedAt,
        viewports: [...document.querySelectorAll<HTMLIFrameElement>(`iframe[title="${kind}"]`)].map((frame) => {
          const { width, height } = frame.getBoundingClientRect();
          return { width, height };
        }),
        response: at(navigation.responseEnd),
        interactive: at(navigation.domInteractive),
        contentLoaded: at(navigation.domContentLoadedEventEnd),
        resources: (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
          .filter((entry) => entry.initiatorType === "script" || entry.initiatorType === "link")
          .map((entry) => ({
            kind: entry.initiatorType,
            start: at(entry.startTime),
            duration: entry.duration,
            bytes: (entry as PerformanceResourceTiming).decodedBodySize,
            transferred: (entry as PerformanceResourceTiming).transferSize,
          })),
      };
    }, kind),
    phases: {
      document: useful.documentAt && useful.documentAt - start,
      module: useful.moduleAt && useful.moduleAt - start,
      component: useful.componentAt && useful.componentAt - start,
      backend: useful.dataAt && useful.dataAt - start,
    },
  };
  results.push(result);
  writeFileSync(
    join(output, "results.json"),
    JSON.stringify(
      {
        revision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(),
        platform: process.platform,
        arch: process.arch,
        chromium: app!.browser.version(),
        baseline: process.env.WEBVIEW_OPEN_BASELINE === "1",
        profile: defaults.map(({ installName }) => installName),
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
  assert.equal(project.extension_warnings?.length ?? 0, 0, JSON.stringify(project.extension_warnings));
  await selectProject(page, project.name);
  for (const kind of ["typical", "large"]) {
    const click = async () => {
      await page.bringToFront();
      assert.equal(await page.evaluate(() => document.visibilityState), "visible", "Measure a visible Electron window");
      // Sessions opens a nested navigation level; return to project navigation before opening the view.
      await page.getByRole("tab", { name: project.name, exact: true }).click();
      await page.evaluate(() => {
        document.addEventListener(
          "click",
          () => {
            (window as typeof window & { openingClickStart: number }).openingClickStart =
              performance.timeOrigin + performance.now();
          },
          { once: true, capture: true },
        );
      });
      await page.getByRole("option", { name: `Opening ${kind}`, exact: true }).click();
      return page.evaluate(() => (window as typeof window & { openingClickStart: number }).openingClickStart);
    };
    await after(page, kind, "first-click", await click(), true);
    assert.equal(
      await page
        .frameLocator(`iframe[title="${kind}"]`)
        .locator(`[data-opening-useful="${kind}"]`)
        .getAttribute("data-payload-bytes"),
      kind === "large" ? "5400000" : "0",
      "Retain the fixed synthetic payload",
    );
    // Leave the view, then re-show its retained iframe. A visible paint must be measured again.
    await page.getByRole("option", { name: "Sessions", exact: true }).click();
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
    // Use the project move action so the additional window receives the same saved view state.
    await page.getByRole("tab", { name: project.name, exact: true }).click({ button: "right" });
    const context = app!.browser.contexts()[0]!;
    const existing = new Set(context.pages());
    const newWindowStart = await epoch(page);
    await page.getByRole("menuitem", { name: "Open in new window", exact: true }).click();
    // Electron creates a lifecycle renderer before the separate workbench renderer.
    const findPopup = () =>
      context
        .pages()
        .find((candidate) => !existing.has(candidate) && URL.parse(candidate.url())?.origin === app!.runtime.origin);
    await expect.poll(findPopup, { timeout: 30_000 }).toBeDefined();
    const popup = findPopup()!;
    await popup.bringToFront();
    await popup.waitForLoadState("domcontentloaded");
    await after(popup, kind, "new-window", newWindowStart, true);
    await popup.close();
    // Moving the project closed its source tab. Restore it before testing restart restoration.
    await selectProject(page, project.name);
    await page.frameLocator(`iframe[title="${kind}"]`).locator(`[data-opening-useful="${kind}"]`).waitFor();
    await app!.close();
    app = undefined;
    const restartStart = Date.now();
    page = await launch();
    await after(page, kind, "restart", restartStart, false);
    await selectProject(page, project.name);
  }
  // Inspect retention only after every measured action; this never warms a following scenario.
  const cacheState = await page.evaluate(async () => {
    if (!(await indexedDB.databases()).some((database) => database.name === "pstdio.first-paint.v1")) return [];
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open("pstdio.first-paint.v1");
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      const records = await new Promise<
        Array<{
          authority: string;
          key: string;
          bytes: number;
          time: number;
          value: { width?: number; height?: number; rects?: unknown[] };
        }>
      >((resolve, reject) => {
        const reading = db.transaction("entries", "readonly").objectStore("entries").getAll();
        reading.onsuccess = () => resolve(reading.result);
        reading.onerror = () => reject(reading.error);
      });
      const authority = localStorage.getItem("pstdio.browserSession.paint-cache");
      return records.map((entry) => {
        let type = "query";
        let view: string | undefined;
        try {
          const key = JSON.parse(entry.key);
          if (key[0] === "metadata" || key[0] === "snapshot") type = key[0];
          if (type === "snapshot") view = /(?:typical|large)$/.exec(String(key[2]))?.[0];
        } catch {
          if (entry.key === "project-presentation") type = "project";
        }
        const geometry = type === "snapshot" ? entry.value : undefined;
        return {
          type,
          view,
          active: entry.authority === authority,
          bytes: entry.bytes,
          at: entry.time,
          width: typeof geometry?.width === "number" ? geometry.width : undefined,
          height: typeof geometry?.height === "number" ? geometry.height : undefined,
          rects: Array.isArray(geometry?.rects) ? geometry.rects.length : undefined,
        };
      });
    } finally {
      db.close();
    }
  });
  viewObservations.push({ event: "paint.cache.summary", entries: cacheState });
  const over = results.filter(
    (result) =>
      result.useful > 500 || (result.scenario === "reload" && (result.fresh ?? Number.POSITIVE_INFINITY) > 500),
  );
  if (process.env.WEBVIEW_OPEN_BASELINE !== "1")
    assert.equal(over.length, 0, `500 ms limit exceeded: ${JSON.stringify(over)}`);
} catch (error) {
  const pages = app?.browser.contexts()[0]?.pages() ?? [];
  for (const [index, page] of pages.entries()) {
    await page.screenshot({ path: join(output, `failure-${index}.png`) }).catch(() => undefined);
    writeFileSync(
      join(output, `failure-${index}.txt`),
      JSON.stringify(
        {
          origin: URL.parse(page.url())?.origin,
          pathname: URL.parse(page.url())?.pathname,
          text: await page.locator("body").innerText().catch(String),
          paints: await page
            .evaluate(() => (window as typeof window & { openingPaints?: Paint[] }).openingPaints)
            .catch(() => []),
        },
        null,
        2,
      ),
    );
  }
  throw error;
} finally {
  writeFileSync(join(output, "browser-errors.json"), JSON.stringify(browserErrors, null, 2));
  const log = join(home, "logs.jsonl");
  const observations = existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .flatMap<Record<string, unknown>>((line) => {
          try {
            const entry = JSON.parse(line);
            if (entry.event === "extension.webview.prewarm")
              return [
                {
                  event: entry.event,
                  workers: entry.workers,
                  workerRssBytes: entry.workerRssBytes,
                  hostRssDelta: entry.rssDelta,
                },
              ];
            if (
              entry.event === "runtime.startup.phase" ||
              entry.event === "runtime.setup.phase" ||
              entry.event === "desktop.workbench.startup"
            )
              return [
                {
                  event: entry.event,
                  at: entry.time,
                  phase: entry.phase,
                  task: entry.task,
                  state: entry.state,
                  elapsedMs: entry.elapsedMs,
                  durationMs: entry.duration_ms,
                },
              ];
            return [];
          } catch {
            return [];
          }
        })
    : [];
  writeFileSync(
    join(output, "startup-and-prewarm.json"),
    JSON.stringify([...observations, ...viewObservations], null, 2),
  );
  await app?.close();
}
