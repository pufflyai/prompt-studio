import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("Monitoring keeps charts reachable on narrow screens and marks stale Relay data unknown", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-14T23:00:00Z") });
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/workspace-monitoring-dashboard.canvas.tsx#Overview",
  );
  const extensions = preview.getByRole("article", { name: "Extensions available on PSX" });
  const accounts = preview.getByRole("article", { name: "User accounts" });
  const section = (name: string) =>
    preview.locator("section").filter({ has: preview.getByRole("heading", { name, exact: true }) });
  const workspaces = section("Running workspaces");
  const nodes = section("Running nodes");
  const templates = section("Running workspaces by template");
  const cost = section("Estimated monthly cost");
  const relay = preview.getByRole("region", { name: "Relay health" });
  const blocks = [extensions, accounts, workspaces, nodes, templates, cost, relay];
  await preview.owner().evaluate((iframe) => {
    iframe.style.width = "300px";
  });
  await expect(extensions).toContainText("38");
  await expect(accounts).toContainText("127");
  await expect(cost.getByText(/Month to date · USD\s+53\.61/)).toBeVisible();
  await expect(cost.getByText(/Forecast · USD\s+124\.64/)).toBeVisible();

  const templateChart = templates.locator("[data-pstdio-chart]");
  const templatePlot = templateChart.getByRole("img", { name: "Running workspaces by template" });
  await templatePlot.focus();
  await templatePlot.press("Home");
  await templatePlot.press("ArrowRight");
  const tooltip = templateChart.getByRole("status", { name: /pst-test: 1/ });
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveAccessibleName(/finished-preview: 2/);
  for (const block of blocks.slice(2)) {
    const heading = block.getByRole("heading", { level: 2 });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeInViewport();
  }
  const costDetail = cost.locator("[data-pstdio-chart]");
  await costDetail.scrollIntoViewIfNeeded();
  await expect(costDetail).toBeInViewport();
  const relayHeader = relay.getByRole("heading", { name: "Relay health", exact: true }).locator("..");
  await expect(relayHeader.getByText("UTC", { exact: true })).toBeVisible();
  await expect(relayHeader.getByText("Warning", { exact: true })).toBeVisible();
  const metrics = [
    "Relay health over time",
    "Relay request latency",
    "Relay request failures",
    "Relay CPU",
    "Relay memory",
  ];
  await expect(relay.locator("[data-pstdio-chart]")).toHaveCount(metrics.length);
  for (const name of metrics) {
    const heading = relay.getByRole("heading", { name });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeInViewport();
  }
  await page.clock.fastForward(91_000);
  await expect(relayHeader.getByText("Unknown", { exact: true })).toBeVisible();
});

test("Relay charts stay visible when the health query is unavailable", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/workspace-monitoring-dashboard.canvas.tsx#HealthUnavailable",
  );
  const relay = preview.getByRole("region", { name: "Relay health" });
  await expect(relay.getByText("Relay health is unavailable.")).toBeVisible();
  const latency = relay.getByRole("img", { name: "Relay request latency, ms, UTC" });
  await expect(latency).toBeVisible();
  await latency.scrollIntoViewIfNeeded();
  await expect(latency).toBeInViewport();
});
