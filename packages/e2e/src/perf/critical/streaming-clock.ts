import type { Page } from "@playwright/test";

export interface StreamClock {
  visible: boolean;
  received: number;
  paints: { text: string; received: number; painted: number }[];
  frames: number[];
  tasks: number[];
}
declare global {
  interface Window {
    criticalStream: StreamClock;
  }
}

/** Observe the application's existing stream body; do not open a second transport or profile CPU. */
export const installStreamingClock = (page: Page) =>
  page.addInitScript(() => {
    if (window !== window.top) return;
    const clock: StreamClock = { visible: false, received: 0, paints: [], frames: [], tasks: [] };
    window.criticalStream = clock;
    let last = performance.now();
    const frame = () => {
      const now = performance.now();
      clock.frames.push(now - last);
      last = now;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    new PerformanceObserver((list) => clock.tasks.push(...list.getEntries().map((entry) => entry.duration))).observe({
      type: "longtask",
      buffered: true,
    });
    const pending: { text: string; received: number }[] = [];
    let scheduled = false;
    const paint = () => {
      if (scheduled || !pending.length) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        if (!clock.visible) {
          pending.length = 0;
          return;
        }
        // Freeze this frame's visible updates before waiting for paint. A
        // mutation between callbacks starts a separate observation interval.
        const log = [...document.querySelectorAll<HTMLElement>('[role="log"]')].find((element) =>
          element.checkVisibility({ visibilityProperty: true }),
        );
        const text = log?.innerText ?? "";
        const visible = pending.filter((entry) => text.includes(entry.text.trimEnd()));
        if (!visible.length) return;
        for (const entry of visible) pending.splice(pending.indexOf(entry), 1);
        requestAnimationFrame(() => {
          const painted = performance.now();
          for (const entry of visible) clock.paints.push({ ...entry, painted });
        });
      });
    };
    new MutationObserver(paint).observe(document, { subtree: true, childList: true, characterData: true });
    // The session browser forwards each incremental message as a chat command
    // chunk. A reconnect snapshot or a repeated delivery is not another update.
    const seen = new Set<string>();
    const collect = (event: string, received: number) => {
      const lines = event.split("\n");
      const kind = lines
        .find((line) => line.startsWith("event:"))
        ?.slice(6)
        .trim();
      if (kind !== "chunk" && kind !== "patch") return;
      const data = lines
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5))
        .join("\n");
      const frame = JSON.parse(data).data;
      const patch = kind === "chunk" ? frame?.patch : frame;
      if (!/^\/messages\/\d+$/.test(patch?.path)) return;
      const text = patch.value?.parts?.[0]?.text;
      if (typeof text !== "string" || !/^Step \d+\./.test(text) || seen.has(text)) return;
      seen.add(text);
      clock.received++;
      if (clock.visible) pending.push({ text, received });
    };
    const original = window.fetch.bind(window);
    Reflect.set(window, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await original(input, init);
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname !== "/v1/session-stream" || !response.body) return response;
      const decoder = new TextDecoder();
      let buffered = "";
      const observed = response.body.pipeThrough(
        new TransformStream({
          transform(chunk, controller) {
            const received = performance.now();
            buffered = (buffered + decoder.decode(chunk, { stream: true })).replaceAll("\r\n", "\n");
            let boundary = buffered.indexOf("\n\n");
            while (boundary >= 0) {
              const event = buffered.slice(0, boundary);
              buffered = buffered.slice(boundary + 2);
              collect(event, received);
              boundary = buffered.indexOf("\n\n");
            }
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(observed, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    });
  });
