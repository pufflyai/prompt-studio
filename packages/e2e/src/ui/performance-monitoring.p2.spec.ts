import { expect, type Page, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin as apiBase } from "../ui-server";

// Prompt Studio Performance Monitoring measures while it is loaded; there is no separate switch.
const meter = (page: Page) => page.frameLocator('iframe[title="Performance"]').getByTestId("performance-status-item");

interface PerformanceOperation {
  operation: string;
  requestId: string;
}

test("measures while the Performance Monitoring extension is loaded and shows its details", async ({
  page,
  request,
}) => {
  const project = await (
    await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name: "Performance monitoring" }) })
  ).json();
  await page.addInitScript((projectId: string) => {
    if (window !== window.top) return;
    const operations: PerformanceOperation[] = [];
    Reflect.set(window, "performanceDetailsOperations", operations);
    window.addEventListener("message", (event) => {
      const details = document.querySelector<HTMLIFrameElement>('iframe[title="Performance details"]');
      const message = event.data;
      if (
        event.source !== details?.contentWindow ||
        message?.action !== "RIMLESS/RPC_REQUEST" ||
        message.callName !== "call"
      )
        return;
      const request = message.args?.[0];
      if (request?.method === "performance.read" && request.params.operation === "query") {
        const { operation, requestId } = request.params.query;
        operations.push({ operation, requestId });
      }
    });
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("react-scan-options", JSON.stringify({ enabled: true }));
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
  }, project.id);
  await page.goto(`/projects/${project.id}/`);

  await expect(meter(page).getByTestId("performance-status-fps")).toBeVisible();
  // Critical: line spacing around a full-height status control must not draw a scrollbar inside the widget.
  expect(await meter(page).evaluate(() => getComputedStyle(document.body).overflowY)).toBe("hidden");
  const details = page.frameLocator('iframe[title="Performance details"]').getByTestId("performance-popover");
  const preparedFrame = page.locator('iframe[title="Performance details"]');
  const highlighting = details.getByRole("checkbox", { name: "Highlight React renders", includeHidden: true });
  await expect(highlighting).toBeEnabled();
  await expect(preparedFrame).toBeHidden();
  const operations = () =>
    page.evaluate(() => Reflect.get(window, "performanceDetailsOperations") as PerformanceOperation[]);
  const observations = async () => (await operations()).filter(({ operation }) => operation === "observe");
  await expect.poll(async () => (await operations()).map(({ operation }) => operation)).toContain("read");
  expect(await observations()).toHaveLength(0);
  await page.locator("footer").getByRole("button", { name: "Performance", exact: true }).click();
  await expect(preparedFrame).toHaveCount(1);
  await expect.poll(() => details.evaluate(() => document.visibilityState)).toBe("visible");
  await expect.poll(observations).toHaveLength(1);
  const [firstObservation] = await observations();
  await expect(details.getByText("CPU is measured in the desktop app", { exact: true })).toBeVisible();
  await expect(highlighting).toBeEnabled();
  await expect(highlighting).not.toBeChecked();
  // Critical: the extension controls the workbench's scanner, not its own iframe.
  await details.getByText("Highlight React renders", { exact: true }).click();
  await expect(highlighting).toBeChecked();
  await expect(page.locator("canvas[data-react-scan]")).toBeVisible();

  // Critical: reopening must reuse the webview document instead of repeating its startup.
  const detailFrame = page.locator('iframe[title="Performance details"]');
  const loadedFrame = await detailFrame.elementHandle();
  await page.locator("footer").getByRole("button", { name: "Performance", exact: true }).click();
  await expect(detailFrame).toBeHidden();
  await expect(page.locator("canvas[data-react-scan]")).toBeVisible();
  await expect.poll(() => details.evaluate(() => document.visibilityState)).toBe("hidden");
  await expect.poll(operations).toContainEqual({ operation: "close", requestId: firstObservation!.requestId });
  expect(await loadedFrame!.evaluate((frame) => frame.isConnected)).toBe(true);
  await page.locator("footer").getByRole("button", { name: "Performance", exact: true }).click();
  await expect(details).toBeVisible();
  await expect.poll(observations).toHaveLength(2);
  expect((await observations())[1]?.requestId).not.toBe(firstObservation!.requestId);
  expect(await detailFrame.evaluate((frame, original) => frame === original, loadedFrame)).toBe(true);
  await expect(highlighting).toBeChecked();
  await details.getByText("Highlight React renders", { exact: true }).click();
  await expect(page.locator("canvas[data-react-scan]")).toBeHidden();
});

test("performance details resize to late content and scroll at the window edge", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Performance popover sizing" }),
  });
  const project = await response.json();
  try {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/`);
    await page.locator("footer").getByRole("button", { name: "Performance", exact: true }).click();

    const frame = page.locator('iframe[title="Performance details"]');
    const details = frame.contentFrame().getByTestId("performance-popover");
    const viewport = details.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
    const metrics = viewport.locator(':scope > [data-part="content"]');
    const highlighting = details.getByRole("checkbox", { name: "Highlight React renders" });
    const highlightLabel = details.getByText("Highlight React renders", { exact: true });
    const copy = details.getByRole("button", { name: "Copy performance snapshot" });
    const popover = page.getByRole("dialog", { name: "Performance details" });
    await expect(details.getByText("CPU is measured in the desktop app")).toBeVisible();
    await expect(highlighting).toBeEnabled();
    const frameHeight = () => frame.evaluate((element) => element.clientHeight);
    await expect.poll(frameHeight).toBeGreaterThan(0);
    await expect.poll(frameHeight).toBeLessThan(700);
    const shortHeight = await frameHeight();
    // Simulate metrics arriving after the workbench has measured the compact view.
    await metrics.evaluate((content, height) => {
      const lateReading = document.createElement("div");
      lateReading.id = "late-reading";
      lateReading.style.height = `${height}px`;
      content.append(lateReading);
    }, 740 - shortHeight);

    await expect.poll(frameHeight).toBeGreaterThan(700);
    await expect.poll(() => viewport.evaluate((element) => element.scrollHeight - element.clientHeight)).toBe(0);
    await expect(highlightLabel).toBeInViewport();

    const lateReading = metrics.locator("#late-reading");
    await lateReading.evaluate((reading) => {
      reading.style.height = "960px";
    });
    await expect
      .poll(() => viewport.evaluate((element) => element.scrollHeight - element.clientHeight))
      .toBeGreaterThan(0);
    await expect
      .poll(() =>
        popover.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          return bounds.top >= 0 && bounds.bottom <= innerHeight;
        }),
      )
      .toBe(true);
    await lateReading.hover({ position: { x: 30, y: 30 } });
    const scrollTop = () => viewport.evaluate((element) => element.scrollTop);
    const beforeWheel = await scrollTop();
    await page.mouse.wheel(0, 200);
    await expect.poll(scrollTop).toBeGreaterThan(beforeWheel);
    await expect(copy).toBeInViewport();
    await expect(highlightLabel).toBeInViewport();
    await highlightLabel.click();
    await expect(highlighting).toBeChecked();

    await lateReading.evaluate((reading) => reading.remove());
    await expect.poll(frameHeight).toBe(shortHeight);
    await expect(highlightLabel).toBeInViewport();
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

test("short status popovers keep fixed bottom actions reachable", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Short status popover" }),
  });
  const project = await response.json();
  try {
    await page.route("**/*.view.details/assets/module.js*", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        headers: { "access-control-allow-origin": "*" },
        body: `export default {
          mount(root) {
            root.innerHTML = '<div style="height:96px">Short content</div><button style="position:fixed;bottom:0">Apply</button>';
            const action = root.querySelector("button");
            action.onclick = () => { action.textContent = "Applied"; };
          }
        };`,
      }),
    );
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/`);
    await page.locator("footer").getByRole("button", { name: "Performance", exact: true }).click();
    const guest = page.frameLocator('iframe[title="Performance details"]');
    await expect(guest.getByText("Short content")).toBeVisible();
    await expect.poll(() => guest.locator("html").evaluate(() => innerHeight)).toBe(96);
    await guest.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(guest.getByRole("button", { name: "Applied", exact: true })).toBeVisible();
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});
