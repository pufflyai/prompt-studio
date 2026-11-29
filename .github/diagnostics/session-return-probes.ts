import { createWriteStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { once } from "node:events";
import type { Page } from "@playwright/test";

const output = process.env.SESSION_RETURN_TRACE!;
const phases: [string, number][] = [];
export const phase = (name: string) => phases.push([name, performance.now()]);

export const beginProfile = async (page: Page) => {
  const context = page.context();
  const cdp = await context.newCDPSession(page);
  await context.tracing.start({ screenshots: false, snapshots: false, sources: false });
  await cdp.send("Tracing.start", {
    transferMode: "ReturnAsStream",
    traceConfig: {
      recordMode: "recordContinuously",
      includedCategories: [
        "blink.user_timing",
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "disabled-by-default-devtools.timeline.frame",
        "latencyInfo",
        "toplevel",
        "cc",
        "v8",
      ],
    },
  });
  return async (elapsed: number | undefined) => {
    const complete = new Promise<{ stream?: string }>((resolve) => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.end");
    const renderer = await page.evaluate(() => {
      const probe = (window as any).__sessionReturn;
      if (!probe) return null;
      probe.observer.disconnect();
      probe.resources?.disconnect();
      return {
        events: probe.events,
        sameViewport: probe.viewport.isConnected && probe.viewport === probe.log.querySelector(':scope > [data-scope="scroll-area"] > [data-part="viewport"]'),
        setupMutations: probe.setupMutations,
        originalRowIds: probe.rowIdsBefore,
        originalLatestIsCurrentRow: probe.row === [...probe.instance.querySelectorAll('[data-chat-message-list-item]')].find((node) => node.getAttribute('data-index') === probe.row?.getAttribute('data-index')),
        samePlacement: probe.instance.isConnected && probe.instance.dataset.workbenchInstance === probe.widgetId,
        originalScrollTop: probe.originalScrollTop,
        visibleAfter: probe.instance.getClientRects().length > 0,
        originalRowConnected: probe.row?.isConnected,
        originalRowsHeld: probe.rows.filter((row: Element) => row.isConnected).length,
        originalRowsTotal: probe.rows.length,
        finalRowIds: [...probe.viewport.querySelectorAll('[data-chat-message-list-item]')].map((row) => row.getAttribute('data-index')),
        originalViewportConnected: probe.viewport?.isConnected,
        originalLatestConnected: probe.latest?.isConnected,
        originalLatestInViewport: probe.viewport?.contains(probe.latest),
        finalViewports: probe.side.querySelectorAll('[role="log"] [data-part="viewport"]').length,
        viewportScrollTop: probe.viewport?.scrollTop,
      };
    });
    await writeFile(join(output, "phases.json"), JSON.stringify({ elapsed, phases, renderer }, null, 2));
    const { stream } = await complete;
    if (stream) {
      const fd = createWriteStream(join(output, "chromium.json"));
      try {
        let eof = false;
        while (!eof) {
          const chunk = await cdp.send("IO.read", { handle: stream, size: 1024 * 1024 });
          eof = chunk.eof;
          if (!fd.write(chunk.data, chunk.base64Encoded ? "base64" : "utf8")) await once(fd, "drain");
        }
      } finally {
        fd.end();
        await once(fd, "finish");
        await cdp.send("IO.close", { handle: stream });
      }
    }
    await context.tracing.stop({ path: join(output, "playwright.zip") });
    await cdp.detach();
  };
};

export const recordIdentity = (latest: Element) => {
  const log = latest.closest('[role="log"]')!;
  const viewport = log.querySelector<HTMLElement>(':scope > [data-scope="scroll-area"] > [data-part="viewport"]')!;
  if (!viewport?.contains(latest)) throw new Error("Cannot anchor the conversation's outer viewport");
  const instance = latest.closest('[data-workbench-instance]') as HTMLElement;
  const side = instance.closest('[data-workbench-panel="side"]')!;
  const row = latest.closest('[data-chat-message-list-item]');
  const rows = [...viewport.querySelectorAll('[data-chat-message-list-item]')];
  const rowIdsBefore = rows.map((node) => node.getAttribute('data-index'));
  const setupMutations: unknown[][] = [];
  const setupObserver = new MutationObserver(() => {
    const signature = [viewport.isConnected, row?.isConnected, latest.isConnected];
    if (setupMutations.at(-1)?.slice(1).join() !== signature.join())
      setupMutations.push([performance.now(), ...signature]);
  });
  setupObserver.observe(instance, { childList: true, subtree: true, attributes: true, attributeFilter: ["inert"] });
  (window as any).__sessionReturnAnchor = {
    latest, viewport, log, instance, side, row, rows, rowIdsBefore, setupObserver, setupMutations,
    widgetId: instance.dataset.workbenchInstance,
    originalScrollTop: viewport.scrollTop,
  };
};

export const timedStart = () => {
  const anchor = (window as any).__sessionReturnAnchor;
  anchor.setupObserver.disconnect();
  const { side, viewport, latest, instance, widgetId, row, rows } = anchor as {
    side: HTMLElement; viewport: HTMLElement; latest: Element; instance: HTMLElement;
    widgetId: string; row: Element; rows: Element[];
  };
  const tab = [...side.querySelectorAll('[role="tab"]')].find((node) => node.getAttribute('data-value') === widgetId)!;
  const events: unknown[][] = [];
  const record = (name: string, ...data: unknown[]) => events.push([name, performance.now(), ...data]);
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.target === tab && m.attributeName === "aria-selected")
        record("selected", tab.getAttribute("aria-selected"), m.oldValue);
      if (m.target === instance && m.type === "attributes")
        record("view-change", m.attributeName, (instance as Element).getAttribute(m.attributeName!), m.oldValue);
    }
    const inner = mutations.filter(({type, target}) => type === "childList" && viewport?.contains(target));
    if (inner.length)
      record("transcript-mutations", inner.length, inner.reduce((n,m) => n + m.addedNodes.length, 0), inner.reduce((n,m) => n + m.removedNodes.length, 0));
    if (mutations.some(({type, target}) => type === "childList" && !viewport?.contains(target)))
      record("side-mutations", viewport?.isConnected, latest?.isConnected);
  });
  observer.observe(side, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "class", "style", "inert"], attributeOldValue: true });
  const onMouse = (event: Event) => {
    if (!tab?.contains(event.target as Node)) return;
    record(event.type, event.timeStamp, event.isTrusted);
    if (event.type === "click")
      requestAnimationFrame(() => {
        record("click-raf1");
        requestAnimationFrame(() => record("click-raf2"));
      });
  };
  for (const name of ["pointerover", "pointerdown", "mousedown", "focusin", "pointerup", "mouseup", "click"])
    document.addEventListener(name, onMouse, { capture: true });
  const onScroll = (event: Event) => { if (event.target === viewport) record("viewport-scroll"); };
  document.addEventListener("scroll", onScroll, { capture: true });
  const resources = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const pathname = new URL(entry.name).pathname;
      if (pathname.includes("/v1/")) record("api-resource", pathname, entry.startTime, entry.duration);
    }
  });
  resources.observe({ type: "resource" });
  (window as any).__sessionReturn = { ...anchor, events, observer, resources };
  record("baseline", !!tab, viewport.isConnected, latest.isConnected, row?.isConnected, rows.filter((row) => row.isConnected).length, rows.length, viewport.querySelectorAll("*").length, instance.className, instance.hasAttribute("inert"));
  const start = performance.now();
  performance.mark("session-return:start", { startTime: start });
  return start;
};
