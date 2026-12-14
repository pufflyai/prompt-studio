import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the responsive Monitoring dashboard keeps its two summary cards and all histories reachable", async ({
  page,
}) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-workspaces/src/workspace-monitoring-dashboard.canvas.tsx#Overview",
  );
  const grid = preview.locator("[data-dashboard-grid]");
  const totals = grid.getByRole("article", { name: "Deployment totals" });
  const cost = grid.getByRole("article", { name: "Estimated monthly cost · partial" });
  const costViewport = cost.locator("[data-scope='scroll-area'][data-part='viewport']");
  await expect(preview.getByRole("article")).toHaveCount(2);
  await expect(totals).toContainText("Extensions available on PSX");
  await expect(totals).toContainText("User accounts");
  await expect(cost.locator("[aria-live='polite']")).toContainText(/USD\s+1\.50/);
  await expect.poll(() => costViewport.evaluate((viewport) => viewport.scrollHeight - viewport.clientHeight)).toBe(0);

  await preview.owner().evaluate((iframe) => {
    iframe.style.width = "380px";
  });
  await expect(grid).toHaveAttribute("data-columns", "1");
  await expect.poll(() => costViewport.evaluate((viewport) => viewport.scrollHeight - viewport.clientHeight)).toBe(0);

  for (const name of ["Running workspaces", "Running workspaces by template", "Running nodes"]) {
    const heading = preview.getByRole("heading", { name, exact: true });
    await heading.scrollIntoViewIfNeeded();
    await expect(heading).toBeInViewport();
  }
});
