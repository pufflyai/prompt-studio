import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: settled layout must not erase a newer keyboard choice under a stationary pointer.
test("menu layout keeps the newer keyboard selection when an old hovered item moves away", async ({ page }, info) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/overlays/resource-context-menu.canvas.tsx#Default",
  );
  await preview.getByText("Right-click here", { exact: true }).click({ button: "right" });
  const first = preview.getByRole("menuitem", { name: "Sidenav entry 1", exact: true });
  const last = preview.getByRole("menuitem", { name: "Sidenav entry 4", exact: true });
  const menu = preview.getByRole("menu");
  await expect(first).toBeVisible();
  await menu.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished));
  });
  await first.hover();
  await expect(first).toHaveAttribute("data-highlighted", "");
  await expect.poll(() => menu.evaluate((element) => element.contains(element.ownerDocument.activeElement))).toBe(true);
  const before = await first.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const events: object[] = [];
    element.ownerDocument.addEventListener(
      "pointerout",
      (event) => {
        if (event.target instanceof Node && element.contains(event.target))
          events.push({ trusted: event.isTrusted, x: event.clientX, y: event.clientY });
      },
      { capture: true, passive: true },
    );
    Reflect.set(element, "geometryLeaveEvidence", events);
    return { x: rect.x, y: rect.y, height: rect.height, width: rect.width };
  });
  await page.keyboard.press("End");
  await expect(last).toHaveAttribute("data-highlighted", "");
  await first.evaluate(async (element) => {
    // Move geometry only; do not move the pointer, focus or menu state.
    (element as HTMLElement).style.transform = `translateY(-${element.getBoundingClientRect().height + 8}px)`;
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  });
  const after = await first.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { y: rect.y, events: Reflect.get(element, "geometryLeaveEvidence") };
  });
  await info.attach("stationary-pointer-layout-controls", {
    body: JSON.stringify({ before, after }),
    contentType: "application/json",
  });
  expect(after.y).toBeLessThan(before.y - before.height);
  expect(
    after.events.some(
      (event: { trusted: boolean; x: number; y: number }) =>
        event.trusted &&
        event.x >= before.x &&
        event.x <= before.x + before.width &&
        event.y >= before.y &&
        event.y <= before.y + before.height,
    ),
  ).toBe(true);
  await expect(last).toBeFocused();
  await expect(last).toHaveAttribute("data-highlighted", "");
});

test("context menu tabs through disabled reasons and returns to the opening control", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/overlays/resource-context-menu.canvas.tsx#KeyboardHelpAndReturn",
  );
  const opener = preview.getByRole("button", { name: "Focus this session" });
  await opener.focus();
  await page.keyboard.press("Shift+F10");
  const menu = preview.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Open session" })).toBeFocused();
  const first = menu.getByRole("img", { name: "Project is read-only" });
  const second = menu.getByRole("img", { name: "Session is running" });
  await page.keyboard.press("Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(second).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(first).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();
});

test("row menus keep a preview open and return focus after a closing action", async ({ page }) => {
  const preview = await openCanvasPreview(page, "packages/ui/src/components/list-row/list-row.canvas.tsx#MenuSurface");
  const row = preview.getByRole("button", { name: "Choose destination (0)", exact: true });
  await row.press("Enter");
  const menu = preview.getByRole("menu");
  await expect(menu.getByText("Keep the menu open while previewing")).toBeVisible();
  await menu.getByRole("menuitem", { name: /Preview/ }).click();
  await expect(menu).toBeVisible();
  await expect(preview.getByRole("button", { name: "Choose destination (1)", exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: "Done", exact: true }).click();
  await expect(menu).toBeHidden();
  await expect(preview.getByRole("button", { name: "Choose destination (2)", exact: true })).toBeFocused();
});
