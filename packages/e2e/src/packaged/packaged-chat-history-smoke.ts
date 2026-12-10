import { expect, type Page } from "@playwright/test";
import { switchSession } from "../helpers/session-side-panel";
import { logTestPhase } from "../scripts/log-test-phase";
import { expectPackagedChatOverflowRecovery, installChatOverflowReplay } from "./packaged-chat-overflow-smoke";

export const expectPackagedChatHistory = async (
  page: Page,
  sessionId: string,
  baseUrl: string,
  headers: Record<string, string>,
) => {
  logTestPhase("Packaged chat history: sticky position");
  const side = page.locator('[data-workbench-panel="side"]');
  const replayTab = page.getByRole("tab", { name: "Motion replay", exact: true });
  const instanceId = await replayTab.locator("..").getAttribute("data-workbench-tab");
  const conversation = page.locator(`[data-workbench-instance="${instanceId}"]`);
  const log = conversation.getByRole("log", { includeHidden: true });
  const viewport = log.locator('[data-scope="scroll-area"][data-part="viewport"]').first();
  await viewport.evaluate((element) => {
    element.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
    element.scrollTop = element.scrollHeight / 2;
  });
  await expect
    .poll(() =>
      viewport.evaluate((element) => {
        // The turn's prompt stays in view as a pinned copy while its reply scrolls underneath.
        const pinned = [...element.querySelectorAll("[data-chat-sticky-user-message]")];
        const top = element.getBoundingClientRect().top;
        return Math.min(...pinned.map((node) => Math.abs(node.getBoundingClientRect().top - top)));
      }),
    )
    .toBeLessThan(20);
  const gaps = await viewport.evaluate(async (element) => {
    const values: number[] = [];
    for (const direction of [1, -1])
      for (let frame = 0; frame < 20; frame++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        element.scrollTop += direction * 4;
        const pinned = [...element.querySelectorAll("[data-chat-sticky-user-message]")];
        const top = element.getBoundingClientRect().top;
        values.push(Math.min(...pinned.map((node) => Math.abs(node.getBoundingClientRect().top - top))));
      }
    return values;
  });
  expect(Math.max(...gaps)).toBeLessThan(20);
  logTestPhase("Packaged chat history: switch away");

  let historyReads = 0;
  const route = "**/extensions/commands/pstdio.session-browser.view.conversation.chat.query/execute";
  await page.route(route, async (request) => {
    if (request.request().postDataJSON()?.params?.renderer?.resource?.id === sessionId) historyReads++;
    await request.continue();
  });
  try {
    await side.getByRole("button", { name: "Add panel", exact: true }).click();
    const openSession = page.getByRole("menuitem", { name: "New session", exact: true });
    const newSession = side.getByRole("tab", { name: "New session", exact: true });
    await expect(openSession.or(newSession)).toBeVisible();
    if (await openSession.isVisible()) await openSession.click();
    await newSession.click({ button: "right" });
    await switchSession(page, "Idle connection");
    await expect(replayTab).toHaveAttribute("aria-selected", "false");
    await expect(log).toBeAttached();
    logTestPhase("Packaged chat history: reopen");
    await replayTab.click();
    await expect(replayTab).toHaveAttribute("aria-selected", "true");
    // Nothing new arrived: selecting the retained session keeps its view and reading position.
    await expect
      .poll(() =>
        viewport.evaluate((element) => {
          const pinned = [...element.querySelectorAll("[data-chat-sticky-user-message]")];
          const top = element.getBoundingClientRect().top;
          return Math.min(...pinned.map((node) => Math.abs(node.getBoundingClientRect().top - top)));
        }),
      )
      .toBeLessThan(20);
    await page.getByRole("button", { name: "Scroll to latest message", exact: true }).click();
    logTestPhase("Packaged chat history: show final response");
    await expect(page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
    expect(historyReads).toBe(0);
    // Abort the real fetch response body at a known point. Browser offline
    // emulation does not reliably terminate an already-open idle SSE response.
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = Object.assign((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
        if (url.pathname !== "/v1/session-stream") return fetch(input, init);
        const interrupt = new AbortController();
        Reflect.set(window, "interruptChatStream", () => interrupt.abort());
        return fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, interrupt.signal]) : interrupt.signal,
        });
      }, window.fetch);
    });
    await installChatOverflowReplay(page, sessionId);
    await page.reload();
    await expect(page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
    await expect(side.getByRole("tab")).toHaveCount(2);
    logTestPhase("Packaged chat history: recover overflow without an error alert");
    await expectPackagedChatOverflowRecovery(page, sessionId, baseUrl, headers);
    logTestPhase("Packaged chat history: recover observation after connection loss");
    const retry = conversation.getByRole("alert").getByRole("button", { name: "Retry", exact: true });
    await page.evaluate(() => Reflect.get(window, "interruptChatStream")());
    await expect(retry).toBeVisible();
    await expect(page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
    const refreshed = page.waitForResponse(
      (response) =>
        response.url().includes("/extensions/commands/pstdio.session-browser.view.conversation.chat.query/execute") &&
        response.request().postDataJSON()?.params?.renderer?.resource?.id === sessionId,
    );
    await retry.click();
    expect((await refreshed).ok()).toBe(true);
    await expect(retry).toBeHidden();
    await expect(page.getByText(/^Step 30\./).filter({ visible: true })).toBeVisible();
    await expect(side.getByRole("tab")).toHaveCount(2);
    // A new fake-harness turn proves the replacement observation is receiving
    // canonical updates; retained DOM and clearing Retry alone cannot prove it.
    const followup = "Reply after the connection recovered";
    const response = await fetch(`${baseUrl}/v1/sessions/${sessionId}/follow-up`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ prompt: followup }),
    });
    expect(response.ok).toBe(true);
    await expect(page.getByText(followup, { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(
      page.getByText(`Fake Agent: follow-up "${followup}"`, { exact: true }).filter({ visible: true }),
    ).toBeVisible();
  } finally {
    await page.unroute(route);
  }
};
