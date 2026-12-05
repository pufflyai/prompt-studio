import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { switchSession } from "../helpers/session-side-panel";
import { logTestPhase } from "../scripts/log-test-phase";
import { expectPackagedChatHistory } from "./packaged-chat-history-smoke";

const expectResizedPanelReopen = async (page: Page, label: string, openName: string, direction: number) => {
  const open = page.getByRole("button", { name: openName, exact: true });
  if (await open.isVisible()) await open.click();
  const handle = page.getByRole("separator", { name: label, exact: true, includeHidden: true });
  const dimensions = () =>
    handle.evaluate((element) => {
      const frame = element.parentElement!.querySelector("[data-dock-content]")!;
      return {
        outer: frame.getBoundingClientRect().width,
        inner: frame.firstElementChild!.getBoundingClientRect().width,
      };
    });
  const settle = () =>
    expect
      .poll(() =>
        handle.evaluate(
          (element) =>
            element
              .parentElement!.getAnimations({ subtree: true })
              .filter(
                (animation) => animation instanceof CSSTransition && animation.transitionProperty === "flex-basis",
              ).length,
        ),
      )
      .toBe(0);
  const dragBy = async (delta: number) => {
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + delta, y, { steps: 8 });
    await page.mouse.up();
  };
  await expect(handle).toBeVisible();
  await settle();
  await dragBy(48 * direction);
  await settle();
  const resized = await dimensions();
  await dragBy((20 - resized.outer) * direction);
  await expect(handle.locator("..")).toHaveAttribute("data-dock-open", "false");
  await open.click();
  await expect(handle).toBeVisible();
  await settle();
  const reopened = await dimensions();
  expect(Math.abs(reopened.outer - resized.outer)).toBeLessThan(1);
  expect(Math.abs(reopened.inner - reopened.outer)).toBeLessThan(1);
};

export const expectPackagedPanelMotion = async (page: Page) => {
  const hide = page.getByRole("button", { name: "Hide Side Panel", exact: true });
  if (await hide.isVisible()) await hide.click();
  await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  const panel = page.getByTestId("workbench-side-panel-attached");
  await expect(panel).toBeVisible();
  await expect
    .poll(() => panel.evaluate((element) => element.closest("[data-dock-content]")!.getAnimations().length))
    .toBe(0);
  const closing = await panel.evaluate(async (element) => {
    const root = element.closest("[data-dock-boundary]")!;
    const frame = element.closest("[data-dock-content]")!;
    (document.querySelector('[aria-label="Hide Side Panel"]') as HTMLElement).click();
    while (root.getAttribute("data-dock-open") !== "false") await new Promise(requestAnimationFrame);
    return {
      width: frame.getBoundingClientRect().width,
      visibility: getComputedStyle(frame).visibility,
      inert: frame.hasAttribute("inert"),
    };
  });
  expect(closing.width).toBeGreaterThan(0);
  expect(closing.visibility).toBe("visible");
  expect(closing.inert).toBe(true);
  await expect(panel).not.toBeVisible();
  expect(await panel.evaluate((element) => element.closest("[data-dock-content]")!.getBoundingClientRect().width)).toBe(
    0,
  );
  const separator = page.getByRole("separator", { name: "Resize Side Panel" });
  await expect(separator).toBeVisible();
  await expect(separator.locator("..")).toHaveAttribute("data-dock-open", "false");
  await expectResizedPanelReopen(page, "Resize sidenav", "Show Sidenav", 1);
  await expectResizedPanelReopen(page, "Resize Side Panel", "Show Side Panel", -1);
};

export const createPackagedStreamingSession = async (
  baseUrl: string,
  projectId: string,
  headers: Record<string, string>,
) => {
  const response = await fetch(`${baseUrl}/v1/sessions`, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      title: "Motion replay",
      prompt: "Replay __fake_long_stream__ __fake_hold__",
      agent: "pstdio.workbench-fixture.harness.fake",
    }),
  });
  expect(response.ok).toBe(true);
  const session = (await response.json()) as { id: string };
  return session.id;
};

// Visible messages retain their DOM as chunks arrive. Older responses may leave the viewport.
export const expectPackagedStreamingMotion = async (
  page: Page,
  baseUrl: string,
  headers: Record<string, string>,
  projectRoot: string,
  sessionId: string,
) => {
  logTestPhase("Packaged chat stream: open replay");
  await page.getByRole("button", { name: "Back to project", exact: true }).click();
  await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  const side = page.locator('[data-workbench-panel="side"]');
  await side.getByRole("button", { name: "Add panel", exact: true }).click();
  const openSession = page.getByRole("menuitem", { name: "New session", exact: true });
  const newSession = side.getByRole("tab", { name: "New session", exact: true });
  await expect(openSession.or(newSession)).toBeVisible();
  if (await openSession.isVisible()) await openSession.click();
  await newSession.click({ button: "right" });
  await switchSession(page, "Motion replay");
  await side.getByRole("tab", { name: "Motion replay", exact: true }).dblclick();
  const transcript = page.getByRole("log").filter({ visible: true }).first();
  await expect(transcript.locator('[data-scope="scroll-area"][data-part="viewport"]').first()).toBeVisible();
  const text = page
    .locator('[data-rich-message="true"] [data-lexical-text="true"]')
    .filter({ hasText: /^Step 1\./, visible: true })
    .first();
  await expect(text).toBeVisible();
  logTestPhase("Packaged chat stream: first chunk visible");
  const earlier = await text.elementHandle();
  // Release the remaining chunks only after the first visible response is observed.
  writeFileSync(join(projectRoot, ".fake-hold-release-1"), "release");
  await expect(
    page
      .getByText(/^Step 2\./)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  expect(await earlier?.evaluate((element) => element.isConnected)).toBe(true);
  logTestPhase("Packaged chat stream: second chunk visible");
  writeFileSync(join(projectRoot, ".fake-hold-release-2"), "release");
  await expect(page.locator(".streaming-text-chunk").first()).toBeAttached();
  await expect
    .poll(
      async () => {
        const state = await fetch(`${baseUrl}/v1/sessions/${sessionId}`, { headers });
        return ((await state.json()) as { status: string }).status;
      },
      { timeout: 15_000 },
    )
    .toBe("completed");
  try {
    await expect(
      page
        .getByText(/^Step 30\./)
        .filter({ visible: true })
        .first(),
    ).toBeVisible();
  } catch (error) {
    console.info(
      "Packaged chat final layout",
      await transcript.evaluate((element) => {
        const viewport = element.querySelector<HTMLElement>('[data-scope="scroll-area"][data-part="viewport"]');
        return {
          top: viewport?.scrollTop,
          height: viewport?.clientHeight,
          contentHeight: viewport?.scrollHeight,
          rows: [...element.querySelectorAll("[data-chat-message-list-item]")].map((row) => ({
            index: row.getAttribute("data-index"),
            top: row.getBoundingClientRect().top,
            height: row.getBoundingClientRect().height,
            text: row.textContent?.slice(0, 40),
          })),
        };
      }),
    );
    throw error;
  }
  logTestPhase("Packaged chat stream: final chunk visible");
  expect(await page.locator(".ai-message__root:visible").count()).toBeLessThan(20);
  await expect
    .poll(() =>
      page
        .locator('[data-rich-message="true"]')
        .evaluateAll((elements) =>
          elements.reduce((count, element) => count + element.getAnimations({ subtree: true }).length, 0),
        ),
    )
    .toBe(0);
  await earlier?.dispose();
  await expectPackagedChatHistory(page, sessionId, baseUrl, headers);
};
