import { strict as assert } from "node:assert";
import { expect, type Page } from "@playwright/test";
import { switchSession } from "../../helpers/session-side-panel";
import { addSideNewSession, openSessionSidePanel } from "../../ui/helpers/resource-actions";
import { phase, recordIdentity, timedStart } from "./session-return-probes";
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
  await page.getByRole("tab", { name: fixture.project.name, exact: true }).click();
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await openSessionSidePanel(page, fixture.session.title);
  const header = page.locator('[data-workbench-panel-header="side"]');
  const streamTab = header.getByRole("tab", { name: fixture.session.title, exact: true });
  const side = page.locator('[data-workbench-panel="side"]');
  const latest = side.getByText(/^Step 30\./).filter({ visible: true });
  await expect(latest).toBeVisible();
  await latest.evaluate(recordIdentity);
  const nextTab = await addSideNewSession(page);
  await nextTab.click({ button: "right" });
  await switchSession(page, other.title);
  await expect(header.getByRole("tab", { name: other.title, exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(streamTab).toHaveAttribute("aria-selected", "false");
  phase("start-evaluate");
  const returning = await page.evaluate(timedStart);
  phase("start-click");
  await streamTab.click();
  phase("start-selected-assert");
  await expect(streamTab).toHaveAttribute("aria-selected", "true");
  phase("start-visible-assert");
  await expect(latest).toBeVisible();
  phase("start-after-paint");
  const painted = await afterPaint(page);
  phase("end-after-paint");
  phase("renderer-start=" + returning);
  phase("renderer-end=" + painted);
  return painted - returning;
};
