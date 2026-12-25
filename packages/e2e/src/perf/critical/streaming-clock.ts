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
    // A watch can start with the first update already in its transcript. Large
    // chat snapshots arrive as ordered base64 fragments on each subscription.
    const fragments = new Map<string, { revision: number; parts: string[] }>();
    const decode = (
      id: string,
      frame: { revision: number; fragment?: { index: number; count: number; data: string } },
    ) => {
      if (!frame?.fragment) return frame;
      const { index, count, data } = frame.fragment;
      if (index === 0) fragments.set(id, { revision: frame.revision, parts: [] });
      const entry = fragments.get(id);
      if (!entry || entry.revision !== frame.revision || entry.parts.length !== index) return;
      entry.parts.push(atob(data));
      if (entry.parts.length !== count) return;
      fragments.delete(id);
      const text = entry.parts.join("");
      const bytes = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    };
    const seen = new Set<string>();
    const observe = (messages: { parts?: { text?: string }[] }[], received: number) => {
      for (const message of messages) {
        const text = message?.parts?.[0]?.text;
        if (typeof text !== "string" || !/^Step ([1-9]|[12]\d|30)\./.test(text) || seen.has(text)) continue;
        seen.add(text);
        clock.received++;
        if (clock.visible) pending.push({ text, received });
      }
    };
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
      const envelope = JSON.parse(data);
      const frame = kind === "chunk" ? decode(envelope.subscription_id, envelope.data) : envelope.data;
      if (Array.isArray(frame?.snapshot?.messages)) observe(frame.snapshot.messages, received);
      const patch = kind === "chunk" ? frame?.patch : frame;
      if (patch?.path === "/messages" && Array.isArray(patch.value)) observe(patch.value, received);
      if (/^\/messages\/\d+$/.test(patch?.path)) observe([patch.value], received);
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
