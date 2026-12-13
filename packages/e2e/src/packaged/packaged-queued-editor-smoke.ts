import { type Browser, expect } from "@playwright/test";
import {
  expectPackagedQueuedCombine,
  expectPackagedQueueReorderDuringAcknowledgement,
} from "./packaged-queued-combine-smoke";
import { logQueuedPhase } from "./packaged-queued-fixture";
import { expectPackagedQueuedSubmission } from "./packaged-queued-submission-smoke";

export const expectPackagedQueuedEditorCancellation = async (
  browser: Browser,
  baseUrl: string,
  headers: Record<string, string>,
  projectId: string,
  sessionId: string,
  acceptsLiveInput = true,
) => {
  const page = await browser.newPage({ extraHTTPHeaders: headers });
  const pointerEvents: unknown[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("[queue pointer] ")) pointerEvents.push(JSON.parse(text.slice(16)));
  });
  try {
    await page.addInitScript((id) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", id);
      const report = (event: Event) => {
        const pointer = event instanceof PointerEvent ? event : undefined;
        if (event.type === "pointermove" && !pointer?.buttons) return;
        const target = event.target instanceof Element ? event.target : null;
        console.info(
          "[queue pointer] " +
            JSON.stringify({
              at: Math.round(performance.now()),
              type: event.type,
              key: event instanceof KeyboardEvent ? event.key : undefined,
              xy: pointer ? [pointer.clientX, pointer.clientY] : undefined,
              buttons: pointer?.buttons,
              primary: pointer?.isPrimary,
              target: target?.closest("button")?.getAttribute("aria-label") ?? target?.tagName,
              row: target?.closest("[data-queued-follow-up-id]")?.textContent?.slice(0, 40),
              source: document.querySelector("[data-drag-source=true]")?.textContent?.slice(0, 40),
            }),
        );
      };
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel", "keydown", "focusin"])
        document.addEventListener(type, report, true);
    }, projectId);
    const resource = encodeURIComponent(`pstdio://extension-resource/session/${sessionId}`);
    logQueuedPhase("editor", "open session page");
    await page.goto(`${baseUrl}/projects/${projectId}/session?resource=${resource}`);
    const editor = page.getByTestId("content-editable").filter({ visible: true }).last();
    await expect(editor).toBeEditable();
    if (acceptsLiveInput) {
      await editor.fill("Send this into the active response");
      await expect(page.getByTestId("send-message-button").filter({ visible: true }).last()).toBeEnabled();
      const delivery = page.waitForResponse(
        (response) => response.request().method() === "POST" && response.url().endsWith(`/sessions/${sessionId}/steer`),
      );
      await editor.press("ControlOrMeta+Enter");
      expect(await (await delivery).json()).toMatchObject({ status: "accepted" });
      await expect(
        page.getByRole("log").getByText("Send this into the active response", { exact: true }),
      ).toBeVisible();
      await expect(page.locator("[data-queued-follow-up-id]")).toHaveCount(3);
      await expect(editor).toBeEmpty();
      await expect(editor).toBeFocused();
    }
    logQueuedPhase("editor", "pending submission and failure recovery");
    await expectPackagedQueuedSubmission(page, sessionId);
    logQueuedPhase("editor", "drag cancellation and independent draft");
    const grip = page.getByRole("button", { name: "Drag queued follow-up 1", exact: true });
    const queue = grip.locator("xpath=ancestor::*[@data-send-now-visible]");
    const topRadius = await queue.evaluate((element) => getComputedStyle(element).borderTopRightRadius);
    await grip.focus();
    await grip.press("Space");
    await expect(page.locator("[data-queued-follow-up-id][data-drag-source=true]")).toHaveCount(1);
    await expect(page.locator("[data-queue-send-now]")).toHaveCount(acceptsLiveInput ? 1 : 0);
    if (!acceptsLiveInput) await expect(queue).toHaveCSS("border-top-right-radius", topRadius);
    await grip.press("Escape");
    const remove = page.getByRole("button", { name: "Remove queued follow-up", exact: true }).first();
    await page.getByRole("button", { name: "Edit queued message: First", exact: true }).hover({ timeout: 5000 });
    expect(
      await remove.evaluate((element) => {
        const row = element.closest("[data-queued-follow-up-id]")!;
        const inset = row.getBoundingClientRect().right - element.getBoundingClientRect().right;
        const padding = Number.parseFloat(getComputedStyle(row).paddingRight);
        return inset - padding;
      }),
    ).toBeGreaterThan(0);
    await expect(remove).toHaveCSS(
      "color",
      await remove.evaluate((element) => {
        const reference = document.createElement("span");
        reference.style.color = "var(--chakra-colors-fg-error)";
        element.append(reference);
        const color = getComputedStyle(reference).color;
        reference.remove();
        return color;
      }),
    );
    await editor.fill("Independent draft");
    await page.getByRole("button", { name: "Edit queued message: First", exact: true }).click();
    await expect(editor).toHaveText("First");
    await editor.fill("Discard this edit");
    await editor.press("Escape");
    await expect(page.getByRole("button", { name: "Update", exact: true })).toHaveCount(0);
    await expect(editor).toHaveText("Independent draft");
    await page.getByRole("button", { name: "Edit queued message: First", exact: true }).click();
    await expect(editor).toHaveText("First");
    await editor.press("Escape");
    await expect(editor).toHaveText("Independent draft");

    if (acceptsLiveInput) {
      logQueuedPhase("editor", "reorder across an acknowledgement during drag");
      await expectPackagedQueueReorderDuringAcknowledgement(page);
      logQueuedPhase("editor", "combine and reorder before the first write finishes");
      await expectPackagedQueuedCombine(page);
    }
  } catch (error) {
    console.info("Queued drag pointer trace", JSON.stringify(pointerEvents.slice(-90), null, 2));
    throw error;
  } finally {
    await page.close();
  }
};
