import { expect, type FrameLocator, type Locator, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#Quote";

// Read the draft one paragraph per line, as it is sent.
const draft = (preview: FrameLocator) => preview.locator("[data-workbench-composer]").getByRole("textbox");
const draftLines = (preview: FrameLocator) =>
  draft(preview).evaluate((editor) => [...editor.querySelectorAll("p")].map((line) => line.textContent ?? ""));

const dragAcross = async (locator: Locator) => {
  const page = locator.page();
  const box = (await locator.boundingBox())!;
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
};

test("quoted text joins the draft and the reply starts below it", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas, "Started draft");
  const quote = preview.getByRole("button", { name: "Quote", exact: true });
  await expect(quote).toHaveCount(0);

  await preview.getByText("Every check passed.").click({ clickCount: 3 });
  await quote.click();
  await expect(quote).toHaveCount(0);
  await expect(draft(preview)).toBeFocused();
  await page.keyboard.type("Which checks?");
  expect(await draftLines(preview)).toEqual(["Two questions.", "", "> Every check passed.", "", "Which checks?"]);

  await dragAcross(preview.getByText("Ask Sam for the certificate."));
  await quote.click();
  await page.keyboard.type("Done.");
  expect((await draftLines(preview)).slice(4)).toEqual([
    "Which checks?",
    "",
    expect.stringMatching(/^> Ask Sam for the certificate/),
    "",
    "Done.",
  ]);
});

test("one undo takes a quote out of the draft", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas, "Started draft");
  await preview.getByText("Every check passed.").click({ clickCount: 3 });
  await preview.getByRole("button", { name: "Quote", exact: true }).click();
  await expect(draft(preview)).toContainText("> Every check passed.");
  await page.keyboard.press("ControlOrMeta+z");
  expect(await draftLines(preview)).toEqual(["Two questions."]);
});

test("a selection across messages leaves out the time and actions between them", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas, "Empty draft");
  await preview.locator("[data-chat-transcript]").evaluate((transcript) => {
    transcript.ownerDocument.getSelection()?.selectAllChildren(transcript);
  });
  await preview.getByRole("button", { name: "Quote", exact: true }).click();
  const lines = (await draftLines(preview)).filter((line) => line !== ">" && line !== "");
  expect(lines).toEqual([
    "> Is the release ready?",
    "> Every check passed.",
    "> The Windows installer is still unsigned.",
    "> Ask Sam for the certificate.",
    "> Run the installer check again.",
  ]);
});

test("quoting is offered only for transcript text while the draft can change", async ({ page }) => {
  let preview = await openCanvasPreview(page, canvas, "Started draft");
  const quote = () => preview.getByRole("button", { name: "Quote", exact: true });
  await draft(preview).getByText("Two questions.").click({ clickCount: 3 });
  await expect(quote()).toHaveCount(0);
  await preview.getByText("Every check passed.").click({ clickCount: 3 });
  await expect(quote()).toBeVisible();
  await preview.getByText("Every check passed.").click();
  await expect(quote()).toHaveCount(0);

  preview = await openCanvasPreview(page, canvas, "Locked composer");
  await preview.getByText("Every check passed.").click({ clickCount: 3 });
  await expect(quote()).toHaveCount(0);
});
