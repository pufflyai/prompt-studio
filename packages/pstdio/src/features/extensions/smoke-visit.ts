import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { Page, Request } from "playwright-core";
import type { ExtensionHostDiagnostic } from "pst-extensions/bridge/diagnostics";
import type { observeSmokePage } from "./smoke-observations";
import type { SmokeResult } from "./smoke-result";

// Report only request methods, origins and paths; queries and bodies may carry credentials.
// Encode the separators so every valid path stays one unambiguous list item.
const describePending = (pending: Set<Request>) =>
  [...pending]
    .map((request) => {
      const url = new URL(request.url());
      const path = url.pathname.replace(
        /[(),;]/g,
        (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      return `${request.method()} ${url.origin}${path}`;
    })
    .join(", ") || "none";
// Name the stalled condition and pending requests so a missed deadline can be attributed without raw browser output.
export const waitForSmokeCondition = async (
  predicate: () => boolean | Promise<boolean>,
  signal: AbortSignal,
  condition: string,
  pending: Set<Request>,
) => {
  const deadline = Date.now() + 10_000;
  while (!(await predicate())) {
    signal.throwIfAborted();
    if (Date.now() > deadline)
      throw new Error(
        `Dashboard readiness deadline exceeded (10000ms) waiting for ${condition}; pending: ${describePending(pending)}.`,
      );
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};
export const hasHostFailure = (events: ExtensionHostDiagnostic[]) =>
  events.some(
    (event) =>
      event.event === "registration-error" || event.event === "webview-error" || event.event === "webview-diagnostic",
  );
export interface SmokeVisit {
  page: Page;
  origin: string;
  projectId: string;
  inventory: WorkbenchExtensionMetadata;
  result: SmokeResult;
  signal: AbortSignal;
  observation: ReturnType<typeof observeSmokePage>;
}
export const checkSmokeComposition = async (input: SmokeVisit, start: number) => {
  const { page, inventory, result, signal, observation } = input;
  await waitForSmokeCondition(
    async () => {
      if (observation.pending.size > 0) return false;
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      return observation.pending.size === 0;
    },
    signal,
    "network idle",
    observation.pending,
  );
  if (await page.locator('[data-workbench-renderer="missing"]').count())
    throw new Error("An active view has no registered renderer.");

  const mounted = await page
    .locator('[data-workbench-view][data-workbench-renderer="mounted"]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-workbench-view")!));
  for (const view of inventory.views.filter((view) => mounted.includes(view.id))) {
    if (view.body.kind === "webview") {
      await waitForSmokeCondition(
        () =>
          observation.events
            .slice(start)
            .some(
              (event) =>
                event.contributionId === view.id &&
                (event.event === "webview-ready" || event.event === "webview-error"),
            ),
        signal,
        `webview ready (${view.id})`,
        observation.pending,
      );
      const failed = hasHostFailure(
        observation.events.slice(start).filter((event) => event.contributionId === view.id),
      );
      result.checks.push({
        id: "webview-load",
        status: failed ? "failed" : "passed",
        extensionId: view.extensionId,
        contributionId: view.id,
      });
      if (failed) result.exitCode = Math.max(result.exitCode, 1);
    }
    if (!result.coverage.visited.includes(view.id)) result.coverage.visited.push(view.id);
  }
};
export const visitSmokePage = async (
  input: SmokeVisit,
  item: { page: WorkbenchExtensionMetadata["pages"][number]; url: string },
) => {
  const { page, origin, projectId, result, signal, observation } = input;
  signal.throwIfAborted();
  observation.setPhase(`page:${item.page.id}`);
  const start = observation.events.length;
  try {
    await page.goto(`${origin}${item.url}`);
    await waitForSmokeCondition(
      () =>
        observation.events
          .slice(start)
          .some((event) => event.event === "registration-ready" && event.projectId === projectId),
      signal,
      "host registration",
      observation.pending,
    );
    const mainRegion = page
      .locator(`[data-workbench-page=${JSON.stringify(item.page.id)}]`)
      .locator('[data-workbench-region="main"]');
    let renderer = mainRegion.locator('[data-workbench-renderer="mounted"]');
    if (item.page.main.kind === "view") {
      const view = item.page.main.view;
      const viewId = view.extensionId === "pstdio" ? view.id : `${view.extensionId}.view.${view.id}`;
      renderer = mainRegion.locator(
        `[data-workbench-view=${JSON.stringify(viewId)}][data-workbench-renderer="mounted"]`,
      );
      // The tab host can paint before its selected section. Empty legacy pages have no section to wait for.
      const body = input.inventory.views.find((entry) => entry.id === viewId)?.body;
      if (body?.kind === "tabs" && body.tabs.length > 0)
        renderer = renderer.locator(
          `[data-view-tabs=${JSON.stringify(viewId)}] [data-workbench-view][data-workbench-renderer="mounted"]:visible`,
        );
    }
    await renderer.first().waitFor();
    await checkSmokeComposition(input, start);
    const failed = hasHostFailure(observation.events.slice(start));
    result.checks.push({
      id: "page-load",
      status: failed ? "failed" : "passed",
      extensionId: result.extension!.id,
      contributionId: item.page.id,
    });
    result.coverage.visited.push(item.page.id);
    if (failed) result.exitCode = Math.max(result.exitCode, 1);
  } catch (error) {
    signal.throwIfAborted();
    result.exitCode = Math.max(result.exitCode, 1);
    result.checks.push({
      id: "page-load",
      status: "failed",
      extensionId: result.extension!.id,
      contributionId: item.page.id,
      message: String(error),
    });
  }
};
