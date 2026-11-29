import { strict as assert } from "node:assert";
import { expect, type Page } from "@playwright/test";
import { afterPaint } from "./desktop-lifecycle";
import { type ProjectFixture, request } from "./desktop-project";

export const measureSessionReturn = async (
  runtime: Parameters<typeof request>[0],
  page: Page,
  fixture: ProjectFixture,
) => {
  const conversation = await request(runtime, `/sessions/${fixture.session.id}/conversation`);
  assert.equal(conversation.messages.length, 131);
  assert.equal(
    conversation.messages
      .slice(101)
      .filter((message: { parts: { type: string }[] }) => message.parts.some((part) => part.type === "tool")).length,
    30,
  );
  // Returning to an open session tab reveals its retained transcript instead of rebuilding it.
  const other = await request(runtime, "/sessions", {
    project_id: fixture.project.id,
    title: "Session tab return",
    agent: "pstdio.workbench-fixture.harness.fake",
  });
  const streamTab = page.getByRole("tab", { name: fixture.session.title, exact: true });
  await streamTab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Pin tab", exact: true }).click();
  await page.getByRole("option", { name: other.title, exact: true }).click();
  await expect(page.getByRole("tab", { name: other.title, exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(streamTab).toHaveAttribute("aria-selected", "false");
  const returning = await page.evaluate(() => performance.now());
  await streamTab.click();
  await expect(streamTab).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
  return (await afterPaint(page)) - returning;
};
