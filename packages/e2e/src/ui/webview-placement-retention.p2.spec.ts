import type { Locator } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/webview-test";
import { uiOrigin } from "../ui-server";

const reattachWebview = (iframe: Locator) =>
  // Reinserting an iframe replaces its browsing context on browsers without moveBefore.
  iframe.evaluate((element) => {
    const parent = element.parentNode!;
    const next = element.nextSibling;
    element.remove();
    parent.insertBefore(element, next);
  });

const interruptedLoads = [
  { title: "returning to a webview left during load completes its first read", reattach: false },
  { title: "returning during a replacement frame load completes its first read", reattach: true },
];

for (const { title, reattach } of interruptedLoads)
  test(title, async ({ page, request }) => {
    const response = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: "Interrupted webview load" }),
    });
    await expect(response).toBeOK();
    const { id } = (await response.json()) as { id: string };
    const moduleRequested = Promise.withResolvers<void>();
    const releaseModule = Promise.withResolvers<void>();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    try {
      await page.addInitScript((projectId: string) => {
        if (window === window.top) localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
      }, id);
      const url = `/projects/${id}/extensions/test.webview-host/host`;
      const iframe = page.locator('iframe[title="Host page"]');
      const counter = iframe.contentFrame().getByLabel("Counter");
      const increment = iframe.contentFrame().getByRole("button", { name: "Increment" });

      if (reattach) {
        await page.goto(url);
        await expect(counter).toHaveText("0");
        await increment.click();
        await expect(counter).toHaveText("1");
      }

      await page.route(
        (url) => url.pathname.endsWith("/test.webview-host.view.page/assets/module.js"),
        async (route) => {
          moduleRequested.resolve();
          await releaseModule.promise;
          // Leaving can remove the browsing context that made this request.
          await route.continue().catch(() => undefined);
        },
        { times: 1 },
      );
      if (reattach) await reattachWebview(iframe);
      else await page.goto(url, { waitUntil: "domcontentloaded" });
      await moduleRequested.promise;
      const loadingFrame = await (await iframe.elementHandle())!.contentFrame();
      expect(loadingFrame).toBeTruthy();

      await page.getByRole("option", { name: "Home", exact: true }).click();
      await expect(page).toHaveURL(/\/extensions\/pstdio\.home\/home$/);
      await expect(iframe).toBeHidden();
      releaseModule.resolve();
      // Let the interrupted load settle before returning, so it cannot use the reopened viewer.
      const closedViewer = "The calling viewer is no longer open";
      await expect.poll(() => loadingFrame!.isDetached() || errors.includes(closedViewer)).toBe(true);

      await page.goBack();
      await expect(page).toHaveURL(url);
      expect(errors).not.toContain(closedViewer);
      const savedCount = reattach ? 1 : 0;
      await expect(counter).toHaveText(String(savedCount));
      await increment.click();
      await expect(counter).toHaveText(String(savedCount + 1));
    } finally {
      releaseModule.resolve();
      await request.delete(`${uiOrigin}/v1/projects/${id}`);
    }
  });

test("moving a webview between panels preserves its browsing context", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Moved webview retention" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    await page.goto(`/projects/${project.id}/extensions/test.webview-host/host`);
    const tab = page.getByRole("tab", { name: "Host page", exact: true });
    await expect(tab).toBeVisible();
    const element = page.locator('iframe[title="Host page"]');
    await expect(element).toBeVisible();
    await expect(element.contentFrame().getByRole("heading", { name: "Host contract" })).toBeVisible();
    const frame = await (await element.elementHandle())?.contentFrame();
    expect(frame).toBeTruthy();
    await frame!.evaluate(() => Reflect.set(window, "placementMarker", "original context"));
    for (const destination of ["Side", "Main"]) {
      await tab.click({ button: "right" });
      await page.getByRole("menuitem", { name: `Move to ${destination}`, exact: true }).click();
      await expect(
        page
          .getByRole("region", { name: destination === "Side" ? "Side Panel" : "Main", exact: true })
          .locator('iframe[title="Host page"]'),
      ).toBeVisible();
      expect(frame!.isDetached()).toBe(false);
      expect(await frame!.evaluate(() => Reflect.get(window, "placementMarker"))).toBe("original context");
      await expect(tab).toBeVisible();
      if (destination === "Side") {
        await expect(page.getByTestId("workbench-side-panel-attached")).toBeVisible();
        await page.getByRole("button", { name: "Float Side Panel", exact: true }).click();
        await page.getByRole("button", { name: "Reattach Side Panel", exact: true }).click();
        await page.getByRole("button", { name: "Float Side Panel", exact: true }).click();
        await page.getByRole("button", { name: "Close Side Panel", exact: true }).click();
        await expect(element).toBeHidden();
        await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
        await expect(element).toBeVisible();
        expect(frame!.isDetached()).toBe(false);
        expect(await frame!.evaluate(() => Reflect.get(window, "placementMarker"))).toBe("original context");
      }
    }
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});

test("a webview connects when its frame is reattached while the runtime loads", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Reattached webview" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const runtimeRequested = Promise.withResolvers<void>();
  const reattached = Promise.withResolvers<void>();
  const isRuntime = (url: URL) => url.pathname.endsWith("/test.webview-host.view.page/runtime");
  let runtimeRequests = 0;
  await page.route(isRuntime, async (route) => {
    runtimeRequests += 1;
    if (runtimeRequests > 1) return route.continue();
    runtimeRequested.resolve();
    await reattached.promise;
    // The reattach aborted this navigation, so the browser may refuse to continue it.
    await route.continue().catch(() => undefined);
  });
  try {
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    // The runtime is deliberately held below; wait for the host document, not the iframe's load.
    await page.goto(`/projects/${project.id}/extensions/test.webview-host/host`, {
      waitUntil: "domcontentloaded",
    });
    await runtimeRequested.promise;
    await reattachWebview(page.locator('iframe[title="Host page"]'));
    reattached.resolve();
    await expect(
      page.locator('iframe[title="Host page"]').contentFrame().getByRole("heading", { name: "Host contract" }),
    ).toBeVisible();
  } finally {
    reattached.resolve();
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});
