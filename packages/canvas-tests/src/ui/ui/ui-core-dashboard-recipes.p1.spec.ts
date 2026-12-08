import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const preview = (name: string, frame: string) =>
  `packages/ui-core/examples/gallery/recipes/${name}.canvas.tsx#${frame}`;

test("the collaborative document preserves peer edits and renders the shared source", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("collaborative-markdown", "Document"));
  const alex = frame.getByRole("textbox", { name: "Alex's editor" });
  const sam = frame.getByRole("textbox", { name: "Sam's editor" });
  await alex.focus();
  await alex.evaluate((node: HTMLTextAreaElement) => {
    const end = node.value.indexOf("\n");
    node.setSelectionRange(end, end);
  });
  await frame.getByRole("button", { name: "Insert peer notes" }).evaluate((node: HTMLButtonElement) => node.click());
  await alex.pressSequentially(" today");
  await expect(sam).toHaveValue(/Launch notes today/);
  const peer = frame.getByRole("region", { name: "Sam's editor" });
  await peer.getByRole("tab", { name: "Preview" }).click();
  await expect(peer.getByRole("heading", { name: "Launch notes today" })).toBeVisible();
  await peer.getByRole("tab", { name: "Preview" }).press("ArrowLeft");
  await expect(sam).toBeVisible();
});

test("parameter lookup stays keyboard accessible while async options arrive", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("parameter-form", "Form"));
  const model = frame.getByRole("combobox", { name: "Model" });
  await model.fill("reas");
  await expect(frame.getByRole("option", { name: "Reasoning" })).toBeVisible();
  await expect(frame.getByRole("listbox")).not.toHaveAttribute("aria-busy", "true");
  await model.press("Enter");
  await expect(model).toHaveValue("Reasoning");
  await frame.getByRole("button", { name: "Run", exact: true }).click();
  await expect(frame.getByText("Running Review changes")).toBeVisible();
});

test("leaving an unfinished lookup resets both the field and the results", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("parameter-form", "Form"));
  const model = frame.getByRole("combobox", { name: "Model" });
  await model.fill("reas");
  await expect(frame.getByRole("option", { name: "Reasoning" })).toBeVisible();
  await model.press("Tab");
  await expect(model).toHaveValue("");
  await model.press("ArrowDown");
  await expect(frame.getByRole("option", { name: "Standard" })).toBeVisible();
});

test("a failed parameter lookup offers a keyboard-reachable retry", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("parameter-form", "Form"));
  const model = frame.getByRole("combobox", { name: "Model" });
  await model.fill("offline");
  await expect(frame.getByRole("alert")).toContainText("Could not load options");
  await model.press("Tab");
  await expect(model).toHaveValue("offline");
  const retry = frame.getByRole("button", { name: "Retry" });
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(model).toBeFocused();
});

test("a pointer retry works while the lookup popup is open", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("parameter-form", "Form"));
  const model = frame.getByRole("combobox", { name: "Model" });
  await model.fill("offline");
  await expect(frame.getByRole("alert")).toBeVisible();
  await expect(model).toHaveAttribute("aria-expanded", "true");
  await frame.getByRole("button", { name: "Retry" }).click();
  await expect(model).toBeFocused();
  await expect(model).toHaveValue("offline");
});

test("the diff browser defers generated content until requested", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("diff-browser", "Changes"));
  await expect(frame.getByText("Ready for review.")).toBeVisible();
  await frame.getByRole("treeitem", { name: /bun\.lock/ }).click();
  await expect(frame.getByText("Generated file changed")).toBeVisible();
  await frame.getByRole("button", { name: "Show changes" }).click();
  await expect(frame.getByText("version = 2")).toBeVisible();
});

test("a failed chat submission leaves the draft and the upload in place", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("chat", "Chat"));
  const input = frame.getByRole("textbox", { name: "Message", exact: true });
  await frame
    .locator("input[type=file]")
    .setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("notes") });
  await input.fill("offline");
  await input.press("Enter");
  await expect(frame.getByRole("alert")).toContainText("The agent is offline");
  await expect(input).toHaveValue("offline");
  await expect(frame.getByRole("button", { name: "Remove notes.txt" })).toBeVisible();
});

test("the terminal reports a transport error and reconnects in place", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("terminal", "Session"));
  await expect(frame.locator(".xterm-rows")).toContainText("Preview terminal");
  await frame.getByRole("button", { name: "Interrupt connection" }).click();
  await expect(frame.getByRole("alert")).toContainText("The connection was interrupted.");
  await frame.getByRole("button", { name: "Retry" }).click();
  await expect(frame.locator(".xterm-helper-textarea")).toBeFocused();
  await expect(frame.getByRole("alert")).toHaveCount(0);
  await expect(frame.locator(".xterm-rows")).toContainText("Preview terminal");
  await frame.getByRole("button", { name: "Run short command" }).click();
  await expect(frame.getByText("Command completed. Opened → Completed")).toBeVisible();
});

test("a Kanban column requests its next provider page when scrolled", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("paged-collections", "WorkItems"));
  await expect(frame.getByRole("row", { name: /In review 1 Alex/ })).toBeVisible();
  await frame.getByRole("tab", { name: "Board" }).click();
  const review = frame.getByRole("region", { name: "In review", exact: true });
  await expect(review.getByRole("button", { name: "In review 25", exact: true })).toHaveCount(0);
  await review.locator('[data-slot="scroll-area-viewport"]').evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect(review.getByRole("button", { name: "In review 25", exact: true })).toBeAttached();
});

test("Monaco starts its packaged worker and reveals a source position", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("code-editor", "TypeScript"));
  await expect(frame.locator(".monaco-editor")).toBeVisible();
  await expect.poll(() => page.workers().length).toBeGreaterThan(0);
  await frame.getByRole("button", { name: "Jump to releaseNotes" }).click();
  await expect(frame.locator(".selected-text").first()).toBeVisible();
});

test("notifications can be searched and dismissed with focus returned to search", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("notification-inbox", "Inbox"));
  const trigger = frame.getByRole("button", { name: "Search notifications" });
  await expect(frame.getByRole("button", { name: "Changes need review, High, unread" })).toContainText("High");
  const search = frame.getByRole("searchbox", { name: "Search notifications" });
  await expect(search).toHaveCount(0);
  await trigger.click();
  await expect(search).toBeFocused();
  await search.fill("changes");
  await expect(frame.getByRole("button", { name: "Build complete", exact: true })).toHaveCount(0);
  await frame.getByRole("button", { name: "Actions for Changes need review" }).click();
  await frame.getByRole("menuitem", { name: "Archive" }).click();
  await expect(search).toBeFocused();
  await expect(frame.getByText("No matching notifications")).toBeVisible();
  await search.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(frame.getByRole("button", { name: "Build complete", exact: true })).toBeVisible();
});

test("parameter numbers step within bounds and passwords can be revealed", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("parameter-form", "Form"));
  const value = frame.getByRole("textbox", { name: "Parallel runs", exact: true });
  const decrease = frame.getByRole("button", { name: "Decrease Parallel runs" });
  await decrease.click();
  await expect(value).toHaveValue("1");
  await expect(decrease).toBeDisabled();
  await frame.getByRole("button", { name: "Increase Parallel runs" }).click();
  await expect(value).toHaveValue("2");
  await value.press("ArrowUp");
  await expect(value).toHaveValue("3");
  const password = frame.getByLabel("Access token", { exact: true });
  await password.fill("canvas-example");
  await expect(password).toHaveAttribute("type", "password");
  await frame.getByRole("button", { name: "Show Access token" }).click();
  await expect(password).toHaveAttribute("type", "text");
});

test("the chat outline jumps back to an older prompt from the keyboard", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("chat-outline", "Conversation"));
  const outline = frame.getByRole("listbox", { name: "Conversation outline" });
  const first = outline.getByRole("option", { name: "What is changing in the dashboard?" });
  const last = outline.getByRole("option", { name: "What should I check next?" });
  await expect(last).toHaveAttribute("aria-current", "location");
  const readingArea = frame.getByLabel("Conversation messages");
  const rail = (await outline.boundingBox())!;
  const reading = (await readingArea.boundingBox())!;
  await expect.poll(async () => (await last.boundingBox())!.y).toBeGreaterThan(reading.y + reading.height / 3);
  expect(rail.x).toBeLessThan(reading.x + reading.width / 3);
  await last.hover();
  await expect(frame.getByRole("tooltip")).toContainText("Compare the dark and light themes");
  await outline.press("Home");
  await expect(frame.getByRole("tooltip")).toContainText("The release adds a shared Workbench");
  await outline.press("Enter");
  await expect(first).toHaveAttribute("aria-current", "location");
  await expect(frame.getByText("What is changing in the dashboard?", { exact: true }).first()).toBeInViewport();
  const transcript = frame.getByLabel("Conversation messages");
  await transcript.evaluate((node) => {
    node.scrollTop = 15;
  });
  await expect.poll(() => transcript.evaluate((node) => node.scrollTop)).toBe(15);
  await outline.press("Enter");
  await expect.poll(() => transcript.evaluate((node) => node.scrollTop)).toBe(0);
  await outline.press("ArrowDown");
  const next = outline.getByRole("option", { name: "Check how the navigator behaves." });
  await expect(outline).toHaveAttribute("aria-activedescendant", (await next.getAttribute("id"))!);
  const nearEnd = outline.getByRole("option", { name: "How do I attach the release notes?" });
  await nearEnd.click();
  await expect
    .poll(() => transcript.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThan(3);
  await expect(nearEnd).toHaveAttribute("aria-current", "location");
  await expect(last).not.toHaveAttribute("aria-current", "location");
  await outline.evaluate((node) => {
    const container = node.closest<HTMLElement>("[data-chat-outline]")?.parentElement?.parentElement;
    if (container) container.style.inlineSize = "40rem";
  });
  await expect(outline).toBeHidden();
});

test("the file selector finds workspace files by path and accepts local files", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("file-selector", "Attachments"));
  const trigger = frame.getByRole("button", { name: "Attach a file" });
  await trigger.click();
  const search = frame.getByRole("combobox", { name: "Search workspace files" });
  await expect(search).toBeFocused();
  await search.fill("theme.ts");
  const matches = frame.getByRole("option", { name: "theme.ts", exact: true });
  await expect(matches).toHaveCount(2);
  await expect(matches.first()).toHaveAccessibleDescription("packages/ui-core/src");
  await expect(matches.last()).toHaveAccessibleDescription("configuration");
  await search.fill("packages/ui-core");
  await frame.getByRole("option", { name: "theme.ts" }).click();
  await expect(trigger).toBeFocused();
  await expect(frame.getByRole("button", { name: "Remove theme.ts" })).toBeVisible();
  await trigger.click();
  const chooser = page.waitForEvent("filechooser");
  await frame.getByRole("option", { name: "Choose files from this device" }).click();
  await (await chooser).setFiles({ name: "guide.txt", mimeType: "text/plain", buffer: Buffer.from("Guide") });
  const remove = frame.getByRole("button", { name: "Remove guide.txt" });
  await remove.click();
  await expect(remove).toHaveCount(0);
});
