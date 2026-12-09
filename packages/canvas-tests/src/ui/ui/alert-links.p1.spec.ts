import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("alert titles and messages expose recovery URLs as keyboard-accessible links", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/feedback.canvas.tsx#Alert",
    "Links",
  );
  const alert = preview.getByRole("alert").filter({ hasText: "Setup failed" });
  const titleLink = alert.getByRole("link", { name: "https://example.com/setup", exact: true });
  await expect(titleLink).toHaveAttribute("href", "https://example.com/setup");
  await expect(alert).toContainText("Setup failed. See “https://example.com/setup”.");
  await expect(titleLink).toHaveAttribute("target", "_blank");
  await expect(titleLink).toHaveAttribute("rel", "noopener noreferrer");
  await expect(titleLink).toHaveCSS("display", "inline");
  await expect(titleLink).toHaveCSS("text-decoration-line", "underline");
  await titleLink.focus();
  await expect(titleLink).toBeFocused();
  await titleLink.press("Tab");

  const statusUrl = "http://localhost:3000/status?check=setup#result";
  const statusLink = alert.getByRole("link", { name: statusUrl, exact: true });
  await expect(statusLink).toHaveAttribute("href", statusUrl);
  await expect(statusLink).toBeFocused();
  await statusLink.click({ trial: true });
  const guideUrl = "https://example.com/guide_(setup)";
  await expect(alert.getByRole("link", { name: guideUrl, exact: true })).toHaveAttribute("href", guideUrl);
  await expect(alert.getByRole("link", { name: "Account settings", exact: true })).toHaveAttribute(
    "href",
    "https://example.com/account",
  );
  await expect(alert.getByText("Unsupported link: javascript:alert(1)")).toBeVisible();
  const callbackUrl = "https://example.com/callback?token=alpha!";
  await expect(alert.getByRole("listitem").getByRole("link", { name: callbackUrl })).toHaveAttribute(
    "href",
    callbackUrl,
  );
  for (const url of ["https://example.com/docs/O'Reilly", "https://example.com/O'Reilly?token=alpha!"]) {
    await expect(alert.getByRole("link", { name: url, exact: true })).toHaveAttribute("href", url);
  }
  await expect(alert).toContainText(
    "See https://example.com/docs/O'Reilly or 'https://example.com/O'Reilly?token=alpha!'.",
  );
  for (const url of [
    "https://example.com/verify!",
    "https://example.com/status",
    "https://example.com/one",
    "https://example.com/two",
  ]) {
    await expect(alert.getByRole("link", { name: url, exact: true })).toHaveAttribute("href", url);
  }
  await expect(alert.getByRole("link")).toHaveCount(11);
  const releaseUrl = `https://example.com/releases/${"notices-".repeat(24)}details`;
  const releaseLink = preview.getByRole("link", { name: releaseUrl, exact: true });
  await expect(releaseLink).toHaveAttribute("href", releaseUrl);
  const releaseViewport = preview
    .locator(".chakra-alert__root")
    .filter({ hasText: "Update available" })
    .locator("[data-part=viewport]");
  expect(await releaseViewport.evaluate((element) => element.scrollWidth)).toBe(
    await releaseViewport.evaluate((element) => element.clientWidth),
  );
});
