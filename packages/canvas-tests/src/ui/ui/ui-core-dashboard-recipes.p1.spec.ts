import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const preview = (name: string, frame: string) =>
  `packages/ui-core/examples/gallery/recipes/${name}.canvas.tsx#${frame}`;

test("the collaborative document preserves peer edits and renders the shared source", async ({ page }) => {
  const frame = await openCanvasPreview(page, preview("collaborative-markdown", "Document"));
  const alex = frame.getByRole("textbox", { name: "Alex's editor" });
  const sam = frame.getByRole("textbox", { name: "Sam's editor" });
  await alex.press("End");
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
  await model.press("Enter");
  await expect(model).toHaveValue("Reasoning");
  await frame.getByRole("button", { name: "Run" }).click();
  await expect(frame.getByText("Running Review changes")).toBeVisible();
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
  await expect(frame.getByText("notes.txt", { exact: true })).toBeVisible();
});
