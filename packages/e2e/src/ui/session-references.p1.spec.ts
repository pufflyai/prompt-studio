import { createPlannerTicket } from "../helpers/planner-api";
import { openSessionsInOneSidePanelTab } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { createResourceActionsProject, prepareResourceActionsDashboard } from "./helpers/resource-actions";

test("choosing a # reference keeps chat focus and links only after send", async ({ page, request }) => {
  const { header, sessions, project } = await openSessionsInOneSidePanelTab(page, request, "Chat references");
  const ticket = await createPlannerTicket(request, uiOrigin, project.id, { content: "# Restore keyboard focus" });
  const side = page.locator('[data-workbench-region="side"]');
  const editor = side.locator(".ps-chat-composer__input:visible").getByTestId("content-editable");
  const additions: string[][] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/resource-anchors/add")) {
      const { resource, anchors } = req.postDataJSON();
      additions.push([resource.id, ...anchors.map((target: { id: string }) => target.id)]);
    }
  });
  await editor.fill("A long draft ".repeat(170));
  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially(" #Session");
  const longMenu = page.locator("[data-reference-menu]");
  await expect(longMenu).toContainText("Session A");
  const field = await side.locator(".ps-chat-composer__input").last().boundingBox();
  const bounds = await longMenu.boundingBox();
  expect(bounds!.height).toBeGreaterThan(30);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(field!.y);
  await editor.press("Escape");
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  await editor.pressSequentially("#no-such-reference-999999");
  await expect(longMenu.getByRole("status")).toHaveText("No matching resources");
  await editor.press("Enter");
  await expect(editor).toContainText("#no-such-reference-999999");
  await editor.press("Escape");
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  await editor.pressSequentially("Compare #Se");
  const suggestion = page.getByRole("option", { name: "Session A", exact: true });
  await expect(suggestion).toBeVisible();
  const menu = page.locator("[data-reference-menu]");
  await expect(menu).toBeVisible();
  const clearOfEditor = () =>
    menu.evaluate((popup) => {
      const field = document.activeElement!.getBoundingClientRect();
      const bounds = popup.getBoundingClientRect();
      return bounds.bottom <= field.top || bounds.top >= field.bottom;
    });
  expect(await clearOfEditor()).toBe(true);
  const original = await menu.elementHandle();
  await editor.pressSequentially("ss");
  await editor.press("Enter");
  await expect(editor).toContainText("Compare #Sess");
  await expect(suggestion).toBeEnabled();
  expect(await original?.evaluate((node) => node.isConnected)).toBe(true);
  expect(await clearOfEditor()).toBe(true);
  await suggestion.click();
  await expect(editor).toBeFocused();
  await expect(editor.locator("[data-resource-reference]")).toHaveText("#Session-A");
  await expect(editor.locator("[data-resource-reference] svg")).toBeVisible();
  await editor.press("ControlOrMeta+a");
  await editor.press("Backspace");
  await expect(editor).toHaveText("");
  await editor.press("ControlOrMeta+z");
  await expect(editor.locator("[data-resource-reference]")).toHaveText("#Session-A");
  // The chosen identity survives a reload, even if a different owner later
  // offers the same shorthand.
  await expect
    .poll(() =>
      page.evaluate(
        ({ name, id }) =>
          Object.entries(localStorage).some(
            ([key, value]) =>
              key.startsWith("pstdio-workbench:chat-draft:") &&
              JSON.parse(value).references?.[`${name}:0`]?.includes(`/session/${id}?`),
          ),
        { name: "session-a", id: sessions[0]!.id },
      ),
    )
    .toBe(true);
  expect(additions).toEqual([]);
  await page.reload();
  await expect(editor.locator("[data-resource-reference]")).toHaveText("#Session-A");
  await editor.click();
  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially(` <something> [something] and #${ticket.shorthand}`);
  await expect(menu).toContainText("Restore keyboard focus");
  await expect(menu.getByRole("option", { name: /Restore keyboard focus/ }).locator("svg")).toBeVisible();
  expect(await clearOfEditor()).toBe(true);
  await editor.press("Enter");
  await expect(menu).toBeHidden();
  await expect(editor.locator("[data-resource-reference]")).toHaveText(["#Session-A", `#${ticket.shorthand}`]);
  // Opening a picked ticket must leave the unsent draft and its links untouched.
  await editor.getByRole("button", { name: `#${ticket.shorthand}`, exact: true }).click();
  await expect(header.getByRole("tab", { name: /Restore keyboard focus/ })).toHaveAttribute("aria-selected", "true");
  await header.getByRole("tab", { name: "Session B", exact: true }).click();
  await expect(editor.locator("[data-resource-reference]")).toHaveCount(2);
  expect(additions).toEqual([]);
  await editor.press("ControlOrMeta+End");
  await editor.press("Enter");
  await expect(
    side.locator("[data-chat-response]").filter({ hasText: "<something> [something]" }).first(),
  ).toBeVisible();
  await expect.poll(() => additions).toEqual([[sessions[1]!.id, sessions[0]!.id, ticket.id]]);
  await expect(side.getByRole("button", { name: `#${ticket.shorthand}`, exact: true }).first()).toBeVisible();
  await expect(side.getByRole("button", { name: "#Session-A", exact: true }).first()).toBeVisible();
});

test("the project compose page links a picked session to the new conversation", async ({ page, request }) => {
  const project = await createResourceActionsProject(request);
  const saved = await request.post("/v1/sessions", {
    data: {
      project_id: project.id,
      title: "Previous discussion",
      prompt: "",
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(saved.ok()).toBe(true);
  const previous = await saved.json();
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.session-browser/conversations/compose`);
  const editor = page
    .locator('[data-workbench-region="main"] [data-testid="content-editable"][contenteditable="true"]')
    .first();
  // Press Enter in the same moment the row appears, before the browser paints it.
  await editor.evaluate((field) => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-reference-menu][aria-busy="false"] [aria-label="Previous discussion"]'))
        return;
      observer.disconnect();
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    });
    observer.observe(document.body, { attributes: true, childList: true, subtree: true });
  });
  await editor.fill("Compare #Previous");
  await expect(editor).toHaveText(/Compare #Previous-discussion/);
  const added = page.waitForRequest((req) => req.url().endsWith("/resource-anchors/add"));
  await editor.press("Enter");
  const { resource, anchors } = (await added).postDataJSON();
  expect(resource.type).toBe("session");
  expect(resource.id).not.toBe(previous.id);
  expect(anchors.map((target: { id: string }) => target.id)).toEqual([previous.id]);
});

test("Enter sends the draft again after the # menu is scrolled out of view", async ({ page, request }) => {
  const { sessions } = await openSessionsInOneSidePanelTab(page, request, "Scrolled references");
  expect(sessions.length).toBeGreaterThan(0);
  const editor = page
    .locator('[data-workbench-region="side"] .ps-chat-composer__input:visible')
    .getByTestId("content-editable");
  const menu = page.locator("[data-reference-menu]");
  await editor.fill("A long draft ".repeat(170));
  await editor.press("ControlOrMeta+End");
  await editor.pressSequentially(" #Session");
  await expect(menu.getByRole("option", { name: "Session A", exact: true })).toBeVisible();
  await editor.hover();
  await page.mouse.wheel(0, -5000);
  await expect(menu).toBeHidden();
  await page.mouse.wheel(0, 5000);
  await editor.press("Enter");
  await expect(editor).toHaveText("");
});
