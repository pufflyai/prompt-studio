import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type CDPSession, chromium, expect, type Locator } from "@playwright/test";
import { noteCreationFixture } from "pstdio-benchmarks/writer";
import { folderProjectInput } from "../helpers/folder-project";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { preparePackagedExtensionSource } from "./packaged-extension-source";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

const repo = resolve(import.meta.dirname, "../../../..");
const editorSelector =
  '[data-workbench-region="main"] [contenteditable="true"]:not([aria-label="Resource activity"] *)';

const seedNotes = async (project: string) => {
  const documents = join(project, ".pstdio/extension-storage/pstdio.notes/documents");
  const ids = [];
  for (let index = 0; index < noteCreationFixture.notes; index++) {
    const id = `note-${String(index).padStart(3, "0")}`;
    ids.push(id);
    const folder = join(documents, id);
    await mkdir(folder, { recursive: true });
    await writeFile(
      join(folder, "content.md"),
      `---\ntitle: Note ${index}\n---\n\n# Note body ${index}\n\n` +
        noteCreationFixture.paragraph.repeat(noteCreationFixture.paragraphsPerNote),
    );
  }
  await writeFile(join(documents, ".order.json"), JSON.stringify(ids));
  return documents;
};

const prepareClickTiming = async (button: Locator) => {
  await button.evaluate(
    (element, { editorSelector, typedText }) => {
      element.addEventListener(
        "click",
        () => {
          performance.mark("notes-create-click");
          const waitForText = () => {
            const editor = document.activeElement;
            if (
              !editor?.matches(editorSelector) ||
              editor.textContent !== typedText ||
              !editor.getBoundingClientRect().height
            ) {
              requestAnimationFrame(waitForText);
              return;
            }
            requestAnimationFrame(() => performance.measure("notes-click-to-type", "notes-create-click"));
          };
          requestAnimationFrame(waitForText);
        },
        { capture: true, once: true },
      );
    },
    { editorSelector, typedText: noteCreationFixture.typedText },
  );
};

const installTiming = (button: Locator) =>
  button.evaluate((button, selector) => {
    const events: { at: number; name: string; value?: unknown }[] = [];
    const ids = new WeakMap<object, number>();
    let nextId = 1;
    let active = true;
    let clicked = false;
    let dropped = 0;
    const add = (name: string, value?: unknown) => {
      if (!active) return;
      if (events.length >= 512) {
        dropped++;
        return;
      }
      events.push({ at: performance.now(), name, value });
    };
    const info = (node: EventTarget | null) => {
      if (!(node instanceof Element)) return null;
      if (!ids.has(node)) ids.set(node, nextId++);
      return {
        id: ids.get(node),
        connected: node.isConnected,
        tag: node.tagName,
        region: node.closest("[data-workbench-focus-region]")?.getAttribute("data-workbench-focus-region"),
        role: node.getAttribute("role"),
        aria: node.getAttribute("aria-label")?.slice(0, 128),
        contenteditable: node.getAttribute("contenteditable"),
      };
    };
    const main = () => document.querySelector('[data-workbench-focus-region="main"]');
    const initialMain = main();
    const initialResourceCount = performance.getEntriesByType("resource").length;
    let resourceBufferFullEvents = 0;
    const onResourceBufferFull = () => {
      resourceBufferFullEvents++;
    };
    performance.setResourceTimingBufferSize(2048);
    performance.addEventListener("resourcetimingbufferfull", onResourceBufferFull);
    let lastMain = initialMain;
    let lastEditor: Element | null = null;
    const onClick = () => {
      clicked = true;
      add("create-click", {
        main: info(main()),
        initialMainSame: main() === initialMain,
        active: info(document.activeElement),
      });
    };
    button.addEventListener("click", onClick, { capture: true, once: true });
    const onFocus = (event: FocusEvent) => {
      if (clicked)
        add(event.type, {
          target: info(event.target),
          related: info(event.relatedTarget),
          active: info(document.activeElement),
        });
    };
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("focusout", onFocus, true);
    const original = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, ...args: Parameters<HTMLElement["focus"]>) {
      if (!clicked) return original.apply(this, args);
      add("focus-before", {
        target: info(this),
        active: info(document.activeElement),
        main: info(main()),
        initialMainSame: main() === initialMain,
        initialMainConnected: initialMain?.isConnected,
        targetMain: info(this.closest("[data-workbench-focus-region]")),
        stack: new Error().stack?.replace(/https?:\/\/[^/\s)]+/g, "[runtime]").slice(0, 8192),
      });
      try {
        return original.apply(this, args);
      } finally {
        add("focus-after", { target: info(this), active: info(document.activeElement) });
      }
    };
    const observer = new MutationObserver(() => {
      if (!clicked) return;
      const currentMain = main();
      const editor = document.querySelector(selector);
      if (currentMain !== lastMain) {
        add("main-node", { node: info(currentMain), initialMainSame: currentMain === initialMain });
        lastMain = currentMain;
      }
      if (editor !== lastEditor) {
        add("editor-node", { node: info(editor), active: info(document.activeElement) });
        lastEditor = editor;
      }
    });
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["contenteditable"],
    });
    const tasks = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) add("longtask", { startTime: entry.startTime, duration: entry.duration });
    });
    tasks.observe({ type: "longtask" });
    add("prepared", { initialMain: info(initialMain), active: info(document.activeElement) });
    let finished: unknown;
    (globalThis as unknown as { notesTiming: { finish(): unknown } }).notesTiming = {
      finish() {
        if (finished) return finished;
        add("snapshot", {
          main: info(main()),
          initialMainSame: main() === initialMain,
          initialMainConnected: initialMain?.isConnected,
          editor: info(document.querySelector(selector)),
          active: info(document.activeElement),
        });
        for (const entry of tasks.takeRecords())
          add("longtask", { startTime: entry.startTime, duration: entry.duration });
        observer.disconnect();
        tasks.disconnect();
        HTMLElement.prototype.focus = original;
        document.removeEventListener("focusin", onFocus, true);
        document.removeEventListener("focusout", onFocus, true);
        button.removeEventListener("click", onClick, true);
        performance.removeEventListener("resourcetimingbufferfull", onResourceBufferFull);
        active = false;
        finished = {
          timeOrigin: performance.timeOrigin,
          resourceTiming: {
            bufferSize: 2048,
            initialResourceCount,
            bufferFullEvents: resourceBufferFullEvents,
            incomplete: initialResourceCount >= 250 || resourceBufferFullEvents > 0,
          },
          events,
          dropped,
          marks: performance
            .getEntriesByType("mark")
            .filter((entry) => entry.name.startsWith("notes-"))
            .map((entry) => entry.toJSON()),
          measures: performance
            .getEntriesByType("measure")
            .filter((entry) => entry.name.startsWith("notes-"))
            .map((entry) => entry.toJSON()),
          resources: performance.getEntriesByType("resource").map((entry) => {
            const timing = entry as PerformanceResourceTiming;
            return {
              path: new URL(timing.name).pathname,
              startTime: timing.startTime,
              duration: timing.duration,
              fetchStart: timing.fetchStart,
              requestStart: timing.requestStart,
              responseStart: timing.responseStart,
              responseEnd: timing.responseEnd,
              initiatorType: timing.initiatorType,
            };
          }),
        };
        return finished;
      },
    };
  }, editorSelector);

// Temporary instrumentation only. No benchmark capture, timing acceptance or product changes.
test("diagnostic: observe current cold Notes HTTP, DOM and focus phases", async () => {
  const events: { at: number; name: string; value?: unknown }[] = [];
  const record = (name: string, value?: unknown) => events.push({ at: Date.now(), name, value });
  const output = join(repo, "packages/e2e/test-results/notes-creation-timing");
  const result: Record<string, unknown> = {
    diagnosticOnly: true,
    productSource: "201424631acc01cf36f03bfe52fb9d175b66e42c",
    source: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(),
    capture: "CPUProfiler-only + lightweight observers; no Trace, descriptive NEVER acceptance evidence",
    cpuProfileOutput: "chromium.cpuprofile",
    cpuProfileProductBasis: "201424631acc01cf36f03bfe52fb9d175b66e42c",
    events,
  };
  let cpuProfile: unknown;
  const cleanupErrors: string[] = [];
  const cleanup = async (name: string, operation: () => Promise<unknown>) => {
    try {
      await operation();
      record(name);
    } catch (error) {
      cleanupErrors.push(`${name}: ${String(error)}`);
      record("cleanup-error", { name, error: String(error) });
    }
  };
  const home = await mkdtemp(join(tmpdir(), "pstdio-notes-benchmark-"));
  record("setup-start");
  try {
    const project = join(home, "project");
    const documents = await seedNotes(project);
    const source = await preparePackagedExtensionSource(join(home, "source"), join(repo, "extensions/pstdio-notes"), {
      install: true,
      dependencies: "declared",
    });
    const runtime = await startPackagedServe(home, {
      PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([{ source, installName: "pstdio-notes" }]),
    });
    try {
      const headers = { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" };
      const created = await fetch(`${runtime.baseUrl}/v1/projects`, {
        method: "POST",
        headers,
        body: JSON.stringify(folderProjectInput({ name: "Notes benchmark" }, project)),
      });
      assert(created.ok, `Creating the Notes project failed: HTTP ${created.status}`);
      const { id: projectId } = (await created.json()) as { id: string };
      await expect
        .poll(async () => {
          const response = await fetch(`${runtime.baseUrl}/v1/projects/${projectId}/extensions/ui`, { headers });
          if (!response.ok) return false;
          const { views } = (await response.json()) as { views?: { id: string }[] };
          return views?.some(({ id }) => id === "pstdio.notes.view.note-editor");
        })
        .toBe(true);
      const browser = await chromium.launch(PROVISIONED_CHROMIUM);
      try {
        const page = await browser.newPage({ viewport: noteCreationFixture.viewport });
        const notesPage = `/projects/${projectId}/extensions/pstdio.notes/notes`;
        await signInBrowser(page, runtime.descriptor, notesPage);
        const sidebar = page.locator('[data-workbench-region="sidenav"]');
        const notes = sidebar.getByRole("option", { name: "Notes", exact: true });
        const first = sidebar.getByRole("option", { name: "Note 0", exact: true });
        await notes.waitFor({ state: "visible" });
        if ((await notes.getAttribute("aria-expanded")) !== "true" && !(await first.isVisible())) await notes.click();
        await first.waitFor({ state: "visible" });
        await expect(page.locator(editorSelector)).toHaveCount(0);
        await notes.hover();
        const create = sidebar.getByRole("button", { name: "New note", exact: true });
        await create.waitFor({ state: "visible" });
        record("fixture", {
          notes: noteCreationFixture.notes,
          browser: browser.version(),
          runtimePid: runtime.descriptor.pid,
        });
        page.on("request", (request) =>
          record("request", { path: new URL(request.url()).pathname, method: request.method() }),
        );
        page.on("response", (response) =>
          record("response", { path: new URL(response.url()).pathname, status: response.status() }),
        );
        page.on("requestfinished", (request) =>
          record("request-finished", { path: new URL(request.url()).pathname, timing: request.timing() }),
        );
        page.on("requestfailed", (request) =>
          record("request-failed", { path: new URL(request.url()).pathname, error: request.failure()?.errorText }),
        );
        page.on("pageerror", (error) => record("page-error", String(error)));
        let cdp: CDPSession | undefined;
        let profiling = false;
        const metrics: { before?: unknown; after?: unknown } = {};
        result.cdpMetrics = metrics;
        result.samplingIntervalUs = 1000;
        const stopProfile = async () => {
          if (!profiling || !cdp) return;
          profiling = false;
          try {
            cpuProfile = (await cdp.send("Profiler.stop")).profile;
          } catch (error) {
            result.profileError = String(error);
          }
          try {
            metrics.after = (await cdp.send("Performance.getMetrics")).metrics;
          } catch (error) {
            result.metricsError = String(error);
          }
        };
        const collect = () =>
          page.evaluate(() => {
            const state = (globalThis as unknown as { notesTiming?: { finish(): unknown } }).notesTiming;
            return state?.finish();
          });
        try {
          cdp = await page.context().newCDPSession(page);
          await cdp.send("Profiler.enable");
          await cdp.send("Profiler.setSamplingInterval", { interval: 1000 });
          await cdp.send("Performance.enable");
          metrics.before = (await cdp.send("Performance.getMetrics")).metrics;
          await cdp.send("Profiler.start");
          profiling = true;
          record("profiler-started");
          await prepareClickTiming(create);
          await installTiming(create);
          const createResponse = page.waitForResponse((response) =>
            new URL(response.url()).pathname.endsWith("/pstdio.notes.command.notes.create/execute"),
          );
          void createResponse.catch(() => {});
          await create.click();
          await page.waitForFunction((selector) => {
            const editor = document.activeElement;
            return editor?.matches(selector) && editor.getBoundingClientRect().height > 0 && editor.textContent === "";
          }, editorSelector);
          record("editor-ready");
          await page.keyboard.type(noteCreationFixture.typedText);
          const elapsed = await page.waitForFunction(
            () => performance.getEntriesByName("notes-click-to-type", "measure")[0]?.duration,
          );
          record("typed-paint", { diagnosticElapsedMs: await elapsed.jsonValue() });
          await stopProfile();
          result.browser = await collect();
          const response = await createResponse;
          assert(response.ok(), `New note failed: HTTP ${response.status()}`);
          const { outcome } = (await response.json()) as { outcome?: { status: string; value?: { id: string } } };
          const id = outcome?.value?.id;
          assert(outcome?.status === "success" && id && /^[\da-f-]{36}$/i.test(id), "New note returned no document ID");
          const file = Bun.file(join(documents, id, "content.md"));
          await expect
            .poll(async () =>
              (await file.text().catch(() => "")).trimEnd().endsWith(`\n${noteCreationFixture.typedText}`),
            )
            .toBe(true);
          record("saved-markdown", true);
          assert(!result.profileError, `CPU profile collection failed: ${result.profileError}`);
          assert(!result.metricsError, `CDP metrics collection failed: ${result.metricsError}`);
          assert.equal(
            events.filter((event) => event.name === "page-error").length,
            0,
            "Browser page errors occurred; captured in phases",
          );
        } finally {
          await stopProfile();
          if (cdp) await cleanup("cdp-detached", () => cdp!.detach());
          if (!result.browser) {
            try {
              result.browser = await collect();
            } catch (error) {
              result.collectionError = String(error);
            }
          }
        }
      } finally {
        await cleanup("browser-closed", () => browser.close());
      }
    } finally {
      await cleanup("runtime-stopped", () => stopProcess(runtime.child));
    }
  } catch (error) {
    result.failure = String(error);
    throw error;
  } finally {
    await cleanup("temporary-home-removed", () => rm(home, { recursive: true, force: true }));
    result.cleanupErrors = cleanupErrors;
    await mkdir(output, { recursive: true });
    if (cpuProfile) {
      try {
        await writeFile(join(output, "chromium.cpuprofile"), JSON.stringify(cpuProfile));
      } catch (error) {
        result.profileWriteError = String(error);
      }
    }
    await writeFile(join(output, "phases.json"), JSON.stringify(result, null, 2));
    console.log("NOTES_CREATION_TIMING", JSON.stringify(result));
  }
  assert.equal(cleanupErrors.length, 0, `Diagnostic cleanup failed: ${cleanupErrors.join("; ")}`);
  assert(!result.profileWriteError, `CPU profile write failed: ${result.profileWriteError}`);
}, 120_000);
