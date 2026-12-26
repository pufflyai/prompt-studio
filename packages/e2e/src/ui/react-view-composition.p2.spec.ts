import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

test("a production React view keeps keyboard and pointer card actions separate from opening the row", async ({
  page,
}, testInfo) => {
  const fixture = fileURLToPath(new URL("./react-view-composition.fixture.tsx", import.meta.url));
  execFileSync("bun", [
    "build",
    fixture,
    "--target=browser",
    "--format=iife",
    "--production",
    "--outdir",
    testInfo.outputPath("bundle"),
  ]);
  await page.setContent('<div id="root"></div>');
  await page.addScriptTag({ path: testInfo.outputPath("bundle/react-view-composition.fixture.js") });
  const button = page.getByRole("button", { name: "Inspect 1" });
  const group = page.getByText("First item").locator("..");
  await expect(group).toHaveCSS("flex-direction", "row");
  await expect(group).toHaveCSS("display", "flex");
  await button.press("Enter");
  await expect(page.locator("output")).toHaveText("inspect");
  await button.press("Space");
  await button.click();
  await page.getByText("First item").click();
  await expect(page.locator("output")).toHaveText("inspect,inspect,inspect,open");
});
