import type { Locator } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { fixtureTest } from "../scripts/fixture-test";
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

const backgroundTest = fixtureTest("backgroundWebview");
const backgroundLoads = [
  { title: "a retained webview completes its first read in the background", reattach: false },
  { title: "a replacement frame completes its first read in the background", reattach: true },
];

for (const { title, reattach } of backgroundLoads)
  backgroundTest(title, async ({ page, request }) => {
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
      const url = `/projects/${id}/extensions/test.background-webview/host`;
      const iframe = page.locator('iframe[title="Background webview"]');
      const counter = iframe.contentFrame().getByLabel("Counter");
      const increment = iframe.contentFrame().getByRole("button", { name: "Increment" });

      if (reattach) {
        await page.goto(url);
        await expect(counter).toHaveText("0");
        await increment.click();
        await expect(counter).toHaveText("1");
      }

      await page.route(
        (url) => url.pathname.endsWith("/test.background-webview.view.page/assets/module.js"),
        async (route) => {
          moduleRequested.resolve();
          await releaseModule.promise;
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
      expect(loadingFrame!.isDetached()).toBe(false);
      releaseModule.resolve();
      const savedCount = reattach ? 1 : 0;
      await expect(counter).toHaveText(String(savedCount));
      await expect(page).toHaveURL(/\/extensions\/pstdio\.home\/home$/);

      await page.goBack();
      await expect(page).toHaveURL(url);
      expect(loadingFrame!.isDetached()).toBe(false);
      expect(errors).not.toContain("The calling viewer is no longer open");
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
    const element = page.locator('iframe[title="Host page"]');
    await expect(element).toBeVisible();
    await expect(element.contentFrame().getByRole("heading", { name: "Host contract" })).toBeVisible();
    const frame = await (await element.elementHandle())?.contentFrame();
    expect(frame).toBeTruthy();
    await frame!.evaluate(() => Reflect.set(window, "placementMarker", "original context"));
    for (const destination of ["Side", "Main"]) {
      if (destination === "Side") await page.getByRole("button", { name: "Page actions" }).click();
      else await tab.click({ button: "right" });
      await page.getByRole("menuitem", { name: `Move to ${destination}`, exact: true }).click();
      await expect(
        page
          .getByRole("region", { name: destination === "Side" ? "Side Panel" : "Main", exact: true })
          .locator('iframe[title="Host page"]'),
      ).toBeVisible();
      expect(frame!.isDetached()).toBe(false);
      expect(await frame!.evaluate(() => Reflect.get(window, "placementMarker"))).toBe("original context");
      if (destination === "Side") {
        await expect(tab).toBeVisible();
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
