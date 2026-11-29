import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Response as BrowserResponse, chromium, expect, type Locator } from "@playwright/test";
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

const saveScriptAssets = async (output: string, responses: Map<string, BrowserResponse>) => {
  const assets = join(output, "assets");
  await mkdir(assets, { recursive: true });
  const manifest: { path: string; bytes: number; file?: string; error?: string }[] = [];
  let total = 0;
  for (const [url, response] of responses) {
    const path = new URL(url).pathname;
    let body: Buffer;
    try {
      body = await response.body();
    } catch (error) {
      manifest.push({ path, bytes: 0, error: String(error) });
      continue;
    }
    if (total + body.length >= 48 * 1024 * 1024) {
      manifest.push({ path, bytes: 0, error: "Asset capture limit exceeded; manifest is incomplete" });
      await writeFile(join(output, "asset-manifest.json"), JSON.stringify(manifest, null, 2));
      await writeFile(
        join(output, "asset-status.json"),
        JSON.stringify({ complete: false, truncated: true, limitBytes: 48 * 1024 * 1024, savedBytes: total }),
      );
      throw new Error("Diagnostic assets exceeded 48MiB; partial manifest retained");
    }
    total += body.length;
    const file = `${manifest.length}-${path.split("/").at(-1)}`;
    await writeFile(join(assets, file), body);
    manifest.push({ path, file, bytes: body.length });
  }
  await writeFile(join(output, "asset-manifest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(
    join(output, "asset-status.json"),
    JSON.stringify({ complete: true, truncated: false, bytes: total }),
  );
};

const saveTrace = async (cdp: CDPSession, stream: string, output: string) => {
  const chunks: Buffer[] = [];
  const limit = 24 * 1024 * 1024;
  let total = 0;
  try {
    while (true) {
      const read = await cdp.send("IO.read", { handle: stream, size: 1024 * 1024 });
      const chunk = Buffer.from(read.data, read.base64Encoded ? "base64" : "utf8");
      if (total + chunk.length >= limit) {
        chunks.push(chunk.subarray(0, limit - total));
        await writeFile(join(output, "chromium-trace.partial.json"), Buffer.concat(chunks));
        await writeFile(
          join(output, "trace-status.json"),
          JSON.stringify({ complete: false, truncated: true, limitBytes: limit, savedBytes: limit }),
        );
        throw new Error("Diagnostic trace exceeded 24MiB; incomplete raw prefix retained");
      }
      chunks.push(chunk);
      total += chunk.length;
      if (read.eof) break;
    }
    await writeFile(join(output, "chromium-trace.json"), Buffer.concat(chunks));
    await writeFile(
      join(output, "trace-status.json"),
      JSON.stringify({ complete: true, truncated: false, bytes: total }),
    );
  } finally {
    await cdp.send("IO.close", { handle: stream });
  }
};

// Temporary diagnostic only: no benchmark capture, acceptance or discovery changes.
// Uses the same canonical fixture to inspect the already-retained B9 failure.
test("diagnostic: split cold Notes creation phases without a timing acceptance assertion", async () => {
  const runtimeOutput: string[] = [];
  const events: { at: number; name: string; value?: unknown }[] = [];
  const record = (name: string, value?: unknown) => events.push({ at: Date.now(), name, value });
  const output = join(repo, "packages/e2e/test-results/notes-creation-profile");
  await mkdir(output, { recursive: true });
  const result: Record<string, unknown> = {
    diagnosticOnly: true,
    productSource: "58f2a4d2aa1e553f9a09e3ff1fb9f3ca0e8388d5",
    capture: "One click-to-typed-paint trace; profiling overhead is not acceptance evidence",
    source: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(),
    events,
  };
  record("setup-start");
  const home = await mkdtemp(join(tmpdir(), "pstdio-notes-benchmark-"));
  try {
    const project = join(home, "project");
    const documents = await seedNotes(project);
    const source = await preparePackagedExtensionSource(join(home, "source"), join(repo, "extensions/pstdio-notes"), {
      install: true,
      dependencies: "declared",
    });
    const runtime = await startPackagedServe(
      home,
      {
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([{ source, installName: "pstdio-notes" }]),
      },
      undefined,
      undefined,
      (chunk) => {
        runtimeOutput.push(chunk.toString());
      },
    );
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
        page.on("request", (request) => record("request", { url: request.url(), method: request.method() }));
        const scriptResponses = new Map<string, BrowserResponse>();
        page.on("response", (response) => {
          record("response", { url: response.url(), status: response.status() });
          if (new URL(response.url()).pathname.endsWith(".js") && response.ok())
            scriptResponses.set(response.url(), response);
        });
        page.on("requestfinished", (request) =>
          record("request-finished", { url: request.url(), timing: request.timing() }),
        );
        page.on("pageerror", (error) => record("page-error", String(error)));
        page.on("console", (message) => {
          if (message.type() === "error") record("console-error", message.text());
        });
        await page.addInitScript((selector) => {
          const state = { events: [] as { at: number; name: string; value?: unknown }[] };
          (globalThis as unknown as { notesProfile: typeof state }).notesProfile = state;
          const add = (name: string, value?: unknown) =>
            state.events.push({ at: performance.timeOrigin + performance.now(), name, value });
          document.addEventListener(
            "click",
            (event) => {
              const target = event.target as Element | null;
              if (
                target?.closest("button")?.getAttribute("aria-label") === "New note" ||
                target?.closest("button")?.textContent?.trim() === "New note"
              )
                add("create-click");
            },
            true,
          );
          document.addEventListener(
            "focusin",
            (event) => {
              if ((event.target as Element | null)?.matches(selector)) add("editor-focus");
            },
            true,
          );
          let present = false;
          new MutationObserver(() => {
            const next = Boolean(document.querySelector(selector));
            if (next && !present) add("editor-mounted");
            present = next;
          }).observe(document, { childList: true, subtree: true });
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) add("longtask", entry.toJSON());
            }).observe({ type: "longtask", buffered: true });
          } catch {}
        }, editorSelector);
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
        const createResponse = page.waitForResponse((response) =>
          new URL(response.url()).pathname.endsWith("/pstdio.notes.command.notes.create/execute"),
        );
        void createResponse.catch(() => {});
        record("before-click");
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Profiler.enable");
        await cdp.send("Profiler.start");
        await cdp.send("Performance.enable");
        const metricsBefore = await cdp.send("Performance.getMetrics");
        await cdp.send("Tracing.start", {
          categories:
            "devtools.timeline,v8,v8.execute,blink.user_timing,disabled-by-default-v8.compile," +
            "disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack," +
            "disabled-by-default-devtools.timeline.invalidationTracking",
          transferMode: "ReturnAsStream",
        });
        await prepareClickTiming(create);
        await create.click();
        await page.waitForFunction((selector) => {
          const editor = document.activeElement;
          return editor?.matches(selector) && editor.getBoundingClientRect().height > 0 && editor.textContent === "";
        }, editorSelector);
        await page.keyboard.type(noteCreationFixture.typedText);
        const elapsed = await page.waitForFunction(
          () => performance.getEntriesByName("notes-click-to-type", "measure")[0]?.duration,
        );
        record("typed-paint", { diagnosticElapsedMs: await elapsed.jsonValue() });

        const cpu = await cdp.send("Profiler.stop");
        await writeFile(join(output, "chromium.cpuprofile"), JSON.stringify(cpu.profile));
        const metricsAfter = await cdp.send("Performance.getMetrics");
        result.metrics = { before: metricsBefore.metrics, after: metricsAfter.metrics };
        const completed = new Promise<{ stream: string }>((resolve) => cdp.once("Tracing.tracingComplete", resolve));
        await cdp.send("Tracing.end");
        const { stream } = await completed;
        await saveTrace(cdp, stream, output);
        await cdp.detach();
        await saveScriptAssets(output, scriptResponses);
        result.browser = await page.evaluate(() => ({
          events: (globalThis as unknown as { notesProfile: { events: unknown[] } }).notesProfile.events,
          resources: performance
            .getEntriesByType("resource")
            .map((entry) => ({ ...entry.toJSON(), absoluteStart: performance.timeOrigin + entry.startTime })),
          measures: performance.getEntriesByType("measure").map((entry) => entry.toJSON()),
        }));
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
      } finally {
        await browser.close();
        record("browser-closed");
      }
    } finally {
      await stopProcess(runtime.child);
      record("runtime-stopped", { pid: runtime.descriptor.pid });
    }
  } finally {
    await rm(home, { recursive: true, force: true });
    record("temporary-home-removed");
    await writeFile(join(output, "phases.json"), JSON.stringify(result, null, 2));
    await writeFile(join(output, "backend-output.log"), runtimeOutput.join(""));
    console.log("NOTES_CREATION_DIAGNOSTIC", JSON.stringify(result));
  }
}, 120_000);
