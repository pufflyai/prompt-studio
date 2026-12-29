import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const activity = "packages/ui/examples/gallery/gallery/data-display.canvas.tsx#Activity";

// Critical risk: linked resources that keyboard users cannot reach, or a long list that hides its rest for good.
test("linked resources open from the keyboard and a long list expands in place", async ({ page }) => {
  const preview = await openCanvasPreview(page, activity, "Linked resources");
  const [short, long] = [0, 1].map((index) => preview.getByRole("group", { name: "Linked resources" }).nth(index));

  await short.getByRole("button", { name: "Preview: Preview 8c862c1" }).press("Enter");
  await expect(preview.getByText("Opened Preview 8c862c1")).toBeVisible();

  await expect(long.getByRole("button", { name: /^Ticket: / })).toHaveCount(4);
  await long.getByRole("button", { name: "Show 5 more" }).press("Enter");
  await expect(long.getByRole("button", { name: /^Ticket: / })).toHaveCount(9);
  await expect(long.getByRole("button", { name: "Show fewer" })).toBeFocused();
  await long.getByRole("button", { name: "Ticket: PS-1708" }).click();
  await expect(preview.getByText("Opened PS-1708")).toBeVisible();
});

// Critical risk: a link that arrives from elsewhere removes the button someone is using and drops their focus.
test("a new link keeps the focused resource and its focus", async ({ page }) => {
  const preview = await openCanvasPreview(page, activity, "Linked resources");
  const links = preview.getByRole("group", { name: "Changing links" });
  const last = links.getByRole("button", { name: "Session: Session 5" });
  await last.press("Enter");
  await expect(links.getByRole("button", { name: "Show 1 more" })).toBeVisible();
  await expect(last).toBeFocused();

  // A window switch blurs the button without moving focus elsewhere in the page.
  await last.evaluate((button) => button.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
  await expect(last).toBeFocused();

  // Pressing the toggle moves focus off the last resource. The toggle must not move before the click lands.
  await links.getByRole("button", { name: "Show 1 more" }).click();
  await expect(links.getByRole("button", { name: "Session: Session 6" })).toBeVisible();
  await links.getByRole("button", { name: "Show fewer" }).click();
  await expect(links.getByRole("button", { name: /^Session: / })).toHaveCount(4);
});

// Critical risk: names that differ only at their end look the same in a narrow panel.
test("a long resource name keeps its beginning and ending when space runs out", async ({ page }) => {
  const preview = await openCanvasPreview(page, activity, "Linked resources", 320);
  const button = preview.getByRole("button", { name: "Ticket: PS-1718 See linked work in each thread" });
  await button.evaluate((element) => {
    element.parentElement!.style.width = "160px";
  });
  const visible = await button.evaluate((element) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (text.nextNode()) nodes.push(text.currentNode as Text);
    // A character counts as visible when no clipping ancestor inside the button cuts it off.
    const shows = (node: Text, offset: number) => {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      const { left, right } = range.getBoundingClientRect();
      for (let box = node.parentElement; box; box = box === element ? null : box.parentElement) {
        const bounds = box.getBoundingClientRect();
        if (left < bounds.left - 1 || right > bounds.right + 1) return false;
      }
      return true;
    };
    const last = nodes.at(-1)!;
    return { start: shows(nodes[0]!, 0), end: shows(last, last.length - 1), text: element.textContent };
  });
  expect(visible).toEqual({ start: true, end: true, text: "PS-1718 See linked work in each thread" });
});
