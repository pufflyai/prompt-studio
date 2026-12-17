// Temporary PS-1478 attribution experiment, separate from the unchanged 500 ms regression gate.
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { type Browser, expect, type Page, type Request } from "@playwright/test";
import { selectProject } from "./critical/desktop-project";
import { memoryRequest } from "./desktop-memory-app";
import { launchOpeningDesktop, withinOpeningDeadline } from "./webview-opening-desktop";
import { prepareOpeningFixture } from "./webview-opening-fixture";
import { prepareOpeningProfile } from "./webview-opening-profile";

const [action, directory, condition = "during-startup", prewarm = "on"] = process.argv.slice(2);
assert(action === "prepare" || action === "sample");
assert(directory);
assert(condition === "during-startup" || condition === "settled");
assert(prewarm === "on" || prewarm === "off");
assert.equal(process.platform, "darwin", "This attribution experiment owns one macOS CI desktop");
const removeFixture = (path: string) => execFileSync("/bin/rm", ["-rf", "--", path]);
const copyFixture = (source: string, destination: string, inputs: string[]) => {
  const started = Date.now();
  // Retain only inventoried setup inputs, never a wildcard protecting newly generated directories.
  const exclusions = inputs.map((path) => `--exclude=/${path.replace(/[\\*?[\]]/g, "\\$&")}`);
  // --ignore-times forces restoration even when a short-lived write kept the same size/mtime.
  execFileSync("/usr/bin/rsync", ["-a", "--ignore-times", "--delete", ...exclusions, `${source}/`, `${destination}/`]);
  console.log(JSON.stringify({ event: "opening.fixture.copy", duration: Date.now() - started }));
};
const output = resolve(directory);
mkdirSync(output, { recursive: true });
const home = join(output, "home");
// Compilation state remains in the reset image, separate from the managed package-download cache.
process.env.BUN_RUNTIME_TRANSPILER_CACHE_PATH = join(home, "runtime-transpiler-cache");
const repo = resolve(import.meta.dirname, "../../../..");
const executable = process.env.PSTDIO_DESKTOP_EXECUTABLE;
assert(executable);
// Every preparation or sample retains the original ten-minute allowance and owned cleanup reserve.
const cleanupSignal = AbortSignal.timeout(600_000);
const signal = AbortSignal.timeout(595_000);
const profilePath = join(output, "profile.json");
const profile =
  action === "prepare"
    ? [
        ...(await prepareOpeningProfile(join(output, "sources"), signal)),
        { installName: "opening-fixture", source: await prepareOpeningFixture(join(output, "fixture")) },
      ]
    : JSON.parse(readFileSync(profilePath, "utf8")).defaults;
const snapshot = join(output, "snapshot");
const inputsPath = join(output, "immutable-inputs.json");
const inventoryInputs = () => {
  const inputs: string[] = [];
  const add = (path: string) => {
    if (existsSync(path)) inputs.push(relative(home, path));
  };
  const packages = (directory: string) => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.name === "node_modules") add(path);
      else if (entry.isDirectory()) packages(path);
    }
  };
  packages(join(home, "extensions"));
  add(join(home, "cache/extension-bun-install"));
  const accepted = join(home, "cache/extension-revisions/accepted");
  if (existsSync(accepted))
    for (const name of readdirSync(accepted).filter((name) => name.endsWith(".json"))) {
      const revision = JSON.parse(readFileSync(join(accepted, name), "utf8"));
      assert(/^[a-f0-9]{16}$/.test(revision.id), "Prepared local revision identity is invalid");
      // Accepted revision source/dependencies are immutable; pointers, leases, staging and new revisions reset.
      add(join(home, "cache/extension-revisions/revisions", revision.id));
    }
  return [...new Set(inputs)].sort();
};
const restoreFixture = (inputs: string[]) => {
  const started = Date.now();
  const discard = join(output, "discard");
  assert(!existsSync(discard), "A prior mutable-state cleanup did not complete");
  mkdirSync(discard);
  let moved = 0;
  const evacuate = (path: string, key: string) => {
    if (inputs.includes(key)) return;
    if (inputs.some((input) => input.startsWith(`${key}/`))) {
      const stat = lstatSync(path);
      assert(stat.isDirectory() && !stat.isSymbolicLink(), "Immutable input ancestor changed identity");
      for (const entry of readdirSync(path)) evacuate(join(path, entry), `${key}/${entry}`);
    } else renameSync(path, join(discard, String(moved++)));
  };
  for (const entry of readdirSync(home)) evacuate(join(home, entry), entry);
  const evacuatedAt = Date.now();
  // Complete deletion before native launch; no background filesystem work overlaps the sample.
  removeFixture(discard);
  const removedAt = Date.now();
  // Snapshot contains only mutable state. APFS clones avoid rereading/rewriting every file;
  // exact immutable inputs remain at their original absolute paths, and symlinks are not followed.
  execFileSync("/bin/cp", ["-cRpP", `${snapshot}/.`, home]);
  console.log(
    JSON.stringify({
      event: "opening.fixture.restore",
      evacuate: evacuatedAt - started,
      remove: removedAt - evacuatedAt,
      clone: Date.now() - removedAt,
      duration: Date.now() - started,
    }),
  );
};
const samplePath = process.env.WEBVIEW_OPEN_SAMPLE_OUTPUT;
assert(action === "prepare" || samplePath);
// Installed rows contain absolute source paths. Restore at this exact path for every serial sample.
if (action === "sample") {
  mkdirSync(samplePath!, { recursive: true });
  // A prepared project avoids repeating installation in every observation. Each sample has an empty
  // browser profile, no query seeds/snapshots/HTTP cache, its own DB copy and its own native processes.
  const inputs: string[] = JSON.parse(readFileSync(inputsPath, "utf8"));
  for (const path of inputs) assert(existsSync(join(home, path)), `Immutable fixture input disappeared: ${path}`);
  restoreFixture(inputs);
  for (const path of inputs) assert(existsSync(join(home, path)), `Immutable fixture input was deleted: ${path}`);
}
const journal = () =>
  existsSync(join(home, "logs.jsonl"))
    ? readFileSync(join(home, "logs.jsonl"), "utf8")
        .split("\n")
        .flatMap<{ event: string; time: string; phase?: string; state?: string; span_id: string }>((line) => {
          try {
            return [JSON.parse(line)];
          } catch {
            return [];
          }
        })
    : [];
const preparation = (at = Infinity) => {
  const entries = journal().filter((entry) => Date.parse(entry.time) <= at);
  const spans = new Set<string>();
  let last = 0;
  for (const entry of entries) {
    if (entry.event !== "runtime.setup.phase") continue;
    last = Math.max(last, Date.parse(entry.time));
    if (entry.state === "started") spans.add(entry.span_id);
    else spans.delete(entry.span_id);
  }
  return {
    active: spans.size,
    quietMs: (Number.isFinite(at) ? at : Date.now()) - last,
    ready: ["app_ready", "extensions_ready"].every((phase) =>
      entries.some((entry) => entry.event === "runtime.startup.phase" && entry.phase === phase),
    ),
  };
};
let pendingPrewarm = 0;
const network: Record<string, unknown>[] = [];
const watch = (page: Page) => {
  const observed = new Map<Request, Record<string, unknown>>();
  const relevant = (request: Request) => /\/extensions\/(?:prewarm|webviews\/)/.test(request.url());
  page.on("request", (request) => {
    if (!relevant(request)) return;
    const url = new URL(request.url());
    const entry = {
      kind: url.pathname.endsWith("/prewarm") ? "prewarm" : "asset",
      file: url.pathname.split("/").at(-1),
      revision: url.pathname.includes("/revisions/"),
      start: Date.now(),
      end: null,
      blocked: prewarm === "off" && url.pathname.endsWith("/prewarm"),
    };
    observed.set(request, entry);
    network.push(entry);
    if (request.url().endsWith("/extensions/prewarm")) pendingPrewarm++;
  });
  const finished = (request: Request) => {
    const entry = observed.get(request);
    if (!entry) return;
    observed.delete(request);
    const url = new URL(request.url());
    if (url.pathname.endsWith("/extensions/prewarm")) pendingPrewarm--;
    const timing = request.timing();
    const timingAvailable = timing.startTime >= 0 && timing.responseEnd >= 0;
    Object.assign(entry, {
      start: timing.startTime >= 0 ? timing.startTime : entry.start,
      end: timingAvailable ? timing.startTime + timing.responseEnd : Date.now(),
      duration: timingAvailable ? timing.responseEnd : null,
      timingAvailable,
      failed: request.failure()?.errorText,
    });
  };
  page.on("requestfinished", finished);
  page.on("requestfailed", finished);
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame() && !page.url().startsWith("about:")) void page.bringToFront().catch(() => {});
  });
};
type Paint = {
  at: number;
  documentAt: number;
  moduleAt: number;
  componentAt: number;
  fresh: boolean;
  dataAt: number;
  resources?: { file: string; start: number; duration: number }[];
};
type Observation = { rootObserved?: number; late: boolean; paints: Paint[] };
type ObservedWindow = typeof window & { openingFirstClick: Observation };
const recorder = () => {
  const state = window as ObservedWindow;
  if (state.openingFirstClick) return;
  const record: Observation = { late: Boolean(document.querySelector("#root")?.firstChild), paints: [] };
  state.openingFirstClick = record;
  const root = () => {
    if (!record.rootObserved && document.querySelector("#root")?.firstChild)
      record.rootObserved = performance.timeOrigin + performance.now();
  };
  new MutationObserver(root).observe(document, { childList: true, subtree: true });
  root();
  window.addEventListener("message", (event) => {
    if (event.data?.openingPaint !== "typical" || event.data.visible === false) return;
    const frame = [...document.querySelectorAll("iframe")].find((frame) => frame.contentWindow === event.source);
    if (frame?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) record.paints.push(event.data);
  });
};
const attach = async (browser: Browser) => {
  const context = browser.contexts()[0]!;
  await context.addInitScript(recorder);
  // Routing changes Chromium caching, so install the identical route in all arms. These are cold
  // first-click samples. The off arm prevents the HTTP request from reaching the runtime at all.
  await context.route("**/extensions/prewarm", (route) =>
    prewarm === "off" ? route.fulfill({ json: { workers: 0, rssDelta: 0, workerRssBytes: 0 } }) : route.continue(),
  );
  context.on("page", watch);
  for (const page of context.pages()) {
    watch(page);
    await page.evaluate(recorder).catch(() => {});
  }
};
// Worker termination can leave trace spans without terminal records. Preserve those spans;
// external quiescence is evidence of settling, never proof that every preparation task completed.
type CpuSample = { at: number; processes: Map<number, { started: string; seconds: number }> };
const cpuSamples: CpuSample[] = [];
let cpuTimer: ReturnType<typeof setInterval> | undefined;
let cpuError: unknown;
const startCpuProbe = (pid: number) => {
  if (action !== "sample") return;
  const sample = () => {
    try {
      const rows = execFileSync("/bin/ps", ["-axo", "pid=,ppid=,pgid=,lstart=,time="], { encoding: "utf8" })
        .trim()
        .split("\n")
        .map((line) => {
          const fields = line.trim().split(/\s+/);
          const [id, parent, group] = fields;
          const time = fields[8];
          const started = fields.slice(3, 8).join(" ");
          assert(
            fields.length === 9 && id && parent && group && time && started,
            "Incomplete owned-process CPU observation",
          );
          const seconds = time.split(":").reduce((total, part) => total * 60 + Number(part), 0);
          assert(Number.isFinite(seconds));
          return { id: Number(id), parent: Number(parent), group: Number(group), started, seconds };
        });
      assert(
        rows.some((row) => row.id === pid),
        "Owned desktop disappeared during CPU observation",
      );
      const owned = new Set([pid, ...rows.filter((row) => row.group === pid).map((row) => row.id)]);
      let previous = 0;
      while (previous !== owned.size) {
        previous = owned.size;
        for (const row of rows) if (owned.has(row.parent)) owned.add(row.id);
      }
      cpuSamples.push({
        at: Date.now(),
        processes: new Map(
          rows
            .filter((row) => owned.has(row.id))
            .map((row) => [row.id, { started: row.started, seconds: row.seconds }]),
        ),
      });
    } catch (error) {
      cpuError = error;
    }
  };
  sample();
  cpuTimer = setInterval(sample, 500);
  cpuTimer.unref();
};
const cpuAt = (at = Date.now()) => {
  if (cpuError) throw cpuError;
  const end = cpuSamples.findLastIndex((sample) => sample.at <= at);
  const last = cpuSamples[end];
  const start = cpuSamples.findLastIndex((sample) => last && sample.at <= last.at - 2_000);
  const first = cpuSamples[start];
  if (!last || !first || at - last.at > 1_000) return { quiet: false, available: false };
  const window = cpuSamples.slice(start, end + 1);
  const stable = window.every((sample, index) => {
    const previous = window[Math.max(0, index - 1)]!;
    return (
      sample.processes.size === first.processes.size &&
      [...first.processes].every(([pid, process]) => {
        const current = sample.processes.get(pid);
        const before = previous.processes.get(pid);
        return current?.started === process.started && before && current.seconds >= before.seconds;
      })
    );
  });
  const cpuSeconds = stable
    ? [...first.processes].reduce(
        (total, [pid, process]) => total + last.processes.get(pid)!.seconds - process.seconds,
        0,
      )
    : null;
  const wallMs = last.at - first.at;
  return {
    available: true,
    quiet: stable && cpuSeconds !== null && cpuSeconds >= 0 && cpuSeconds / (wallMs / 1_000) <= 0.1,
    stable,
    cpuSeconds,
    wallMs,
    sampledAt: last.at,
    processes: last.processes.size,
  };
};
let app: Awaited<ReturnType<typeof launchOpeningDesktop>> | undefined;
const launchAt = Date.now();
try {
  app = await launchOpeningDesktop(
    executable,
    home,
    profile,
    signal,
    cleanupSignal,
    startCpuProbe,
    attach,
    action === "prepare",
  );
  // The shared helper has a five-second root assertion. Observe slow startup under this
  // diagnostic's existing deadline, retaining every elapsed millisecond in the phase clock.
  let page: Page | undefined;
  while (!page) {
    signal.throwIfAborted();
    page = app.browser
      .contexts()[0]
      ?.pages()
      .find((candidate) => candidate.url().startsWith(app!.runtime.origin));
    if (!page) await Bun.sleep(100);
  }
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  // Playwright retries document replacement; the existing deadline race remains authoritative
  // even when owned process cleanup fails. No clock or observation allowance is extended.
  await withinOpeningDeadline(
    page.waitForFunction(() => Boolean(document.querySelector("#root")?.firstChild), undefined, { timeout: 0 }),
    signal,
  );
  if (action === "prepare") mkdirSync(join(output, "project"), { recursive: true });
  const project =
    action === "prepare"
      ? await memoryRequest(app.runtime, "/projects", {
          name: "Webview opening",
          initial_workspace: { provider_id: "pstdio.root", params: { path: join(output, "project") } },
        })
      : JSON.parse(readFileSync(profilePath, "utf8")).project;
  if (action === "prepare") {
    assert.equal(project.extension_warnings?.length ?? 0, 0);
    writeFileSync(profilePath, JSON.stringify({ defaults: profile, project }));
  } else {
    await selectProject(page, project.name);
    await page.getByRole("tab", { name: project.name, exact: true }).click();
    await page.getByRole("option", { name: "Opening typical", exact: true }).waitFor({ state: "visible" });
  }
  if (action === "sample") {
    await page.bringToFront();
    assert.equal(await page.evaluate(() => document.visibilityState), "visible");
  }
  if (action === "sample") {
    await page.evaluate(() =>
      document.addEventListener(
        "click",
        () => {
          (window as typeof window & { openingClickAt: number }).openingClickAt =
            performance.timeOrigin + performance.now();
        },
        { once: true, capture: true },
      ),
    );
  }
  // The condition is observed before the controlled input starts, including its hover/focus
  // prelude. Keep that evidence separate from activity caused by the input at the DOM click.
  const inspectCondition = () => {
    const at = Date.now();
    return { at, preparation: preparation(at), cpu: cpuAt(at), pendingPrewarm };
  };
  let conditionEvidence: ReturnType<typeof inspectCondition> | undefined;
  if (action === "sample" && condition === "settled") {
    await expect
      .poll(
        () => {
          const evidence = inspectCondition();
          const state = evidence.preparation;
          if (state.ready && state.quietMs >= 2_000 && !evidence.pendingPrewarm && evidence.cpu.quiet) {
            conditionEvidence = evidence;
            return true;
          }
          return false;
        },
        { timeout: 120_000 },
      )
      .toBe(true);
  }
  if (action === "sample") {
    conditionEvidence ??= inspectCondition();
    const {
      at: conditionAt,
      preparation: stateAtCondition,
      cpu: cpuAtCondition,
      pendingPrewarm: pendingPrewarmAtCondition,
    } = conditionEvidence;
    const interactionAt = Date.now();
    assert(interactionAt - conditionAt <= 1_000, "Pre-input condition evidence became stale");
    await page.getByRole("option", { name: "Opening typical", exact: true }).click();
    const clickAt = await page.evaluate(() => (window as typeof window & { openingClickAt: number }).openingClickAt);
    await page.waitForFunction(
      (click) =>
        (window as ObservedWindow).openingFirstClick?.paints.some(
          (paint: Paint) => paint.at >= click && paint.fresh && paint.dataAt >= click,
        ),
      clickAt,
      { timeout: 30_000 },
    );
    const observation = await page.evaluate(() => ({
      document: performance.timeOrigin,
      ...(window as ObservedWindow).openingFirstClick,
    }));
    assert(!observation.late, "Root observer attached after root content; sample is incomplete");
    const paint = observation.paints.find((paint: Paint) => paint.at >= clickAt) as Paint;
    assert(paint?.documentAt && paint.moduleAt && observation.rootObserved);
    const phases = {
      document: observation.document,
      rootObserved: observation.rootObserved,
      webviewDocument: paint.documentAt,
      module: paint.moduleAt,
      component: paint.componentAt,
      backend: paint.dataAt,
      paint: paint.at,
    };
    const relative = (start: number) =>
      Object.fromEntries(Object.entries(phases).map(([key, at]) => [key, at - start]));
    const stateAtClick = preparation(clickAt);
    const pendingPrewarmAtClick = network.filter(
      (entry) =>
        entry.kind === "prewarm" &&
        !entry.blocked &&
        Number(entry.start) <= clickAt &&
        (entry.end === null || Number(entry.end) >= clickAt),
    ).length;
    const cpuAtClick = cpuAt(clickAt);
    // Open spans are retained as unresolved evidence; silence does not close them.
    let observedCondition = "busy-unattributed";
    if (!stateAtCondition.ready || stateAtCondition.quietMs < 2_000 || pendingPrewarmAtCondition > 0)
      observedCondition = "during-startup";
    else if (!cpuAtCondition.available) observedCondition = "insufficient-evidence";
    else if (cpuAtCondition.quiet) observedCondition = "settled";
    const result = {
      revision: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim(),
      condition,
      prewarm,
      chromium: app.browser.version(),
      launchAt,
      clickAt,
      conditionAt,
      interactionAt,
      conditionToInteraction: interactionAt - conditionAt,
      clickAfterInteraction: clickAt - interactionAt,
      preparationAtCondition: stateAtCondition,
      cpuAtCondition,
      pendingPrewarmAtCondition,
      clickAfterLaunch: clickAt - launchAt,
      phasesFromLaunch: relative(launchAt),
      phasesFromClick: relative(clickAt),
      preparationAtClick: stateAtClick,
      cpuAtClick,
      settlingDefinition:
        "before controlled input: observed-quiescence, ready, trace/prewarm quiet >=2s, stable owned tree CPU <=10% of one core over >=2s; DOM click clock unchanged",
      allObservedTraceSpansClosed: stateAtCondition.active === 0,
      pendingPrewarmAtClick,
      observedCondition,
      network,
      resources: paint.resources,
      over500: paint.at - clickAt > 500,
    };
    writeFileSync(join(samplePath!, "result.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  }
} finally {
  clearInterval(cpuTimer);
  if (action === "sample")
    writeFileSync(
      join(samplePath!, "cpu.json"),
      JSON.stringify(
        {
          error: cpuError ? String(cpuError) : null,
          samples: cpuSamples.map((sample) => ({ at: sample.at, processes: [...sample.processes] })),
        },
        null,
        2,
      ),
    );
  const evidence = journal().filter((entry) =>
    [
      "runtime.startup.phase",
      "runtime.setup.phase",
      "desktop.workbench.startup",
      "extension.webview.prewarm",
      "extension.webview.asset.completed",
    ].includes(entry.event),
  );
  writeFileSync(
    join(action === "prepare" ? output : samplePath!, "startup-and-prewarm.json"),
    JSON.stringify(evidence, null, 2),
  );
  await app?.close();
  for (const name of ["electron-user-data", "logs.jsonl", "runtime.json"]) removeFixture(join(home, name));
  if (action === "prepare") {
    const inputs = inventoryInputs();
    writeFileSync(inputsPath, JSON.stringify(inputs, null, 2));
    copyFixture(home, snapshot, inputs);
  }
}
// Every owned native process and synchronous evidence write has settled. Do not retain the
// Playwright driver's incidental handles between this serial experiment's subprocesses.
process.exit(0);
