import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const setup = "extensions/pstdio-onboarding/src/onboarding.canvas.tsx";

test("onboarding choices respond to labels and keyboard and keep their state when going back", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${setup}#Harnesses`);
  const codex = preview.getByRole("checkbox", { name: "Codex", exact: true });
  await expect(codex).toBeChecked();
  await preview.getByText("Codex", { exact: true }).click();
  await expect(codex).not.toBeChecked();
  await codex.press("Space");
  await expect(codex).toBeChecked();

  await preview.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "What do you want to work on?" })).toBeFocused();
  const planning = preview.getByRole("checkbox", { name: "Project planning" });
  await planning.press("Space");
  await expect(planning).toBeChecked();
  await preview.getByRole("button", { name: "Back", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "Choose your harnesses" })).toBeFocused();
  await expect(codex).toBeChecked();
});

test("onboarding prevents changes to a submitted selection while it is saving", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${setup}#PendingSave`);
  const next = preview.getByRole("button", { name: "Continue", exact: true });
  await next.click();
  await expect(next).toBeDisabled();
  await expect(preview.getByRole("checkbox", { name: "Codex", exact: true })).toBeDisabled();
  await expect(preview.getByRole("button", { name: "Skip setup", exact: true })).toBeDisabled();
});
