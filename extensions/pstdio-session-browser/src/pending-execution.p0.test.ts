import { expect, test } from "bun:test";
import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { watchConversation } from "./watch";
import { createWatchObservationFixture } from "./watch-observation.test-fixture";

test("a running transcript stays read-only until its source execution is qualified", async () => {
  const view = extension.views?.find(({ id }) => id === "conversation")?.body;
  if (view?.kind !== "chat") throw new Error("Sessions must provide their conversation renderer.");
  let shown: ChatRendererSnapshot = { ...view.initial };
  const f = createWatchObservationFixture();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const streamed = Promise.withResolvers<void>();
  f.state.readExecution = async () => {
    held.resolve();
    await release.promise;
    return { kind: "remote", available: true } as Awaited<ReturnType<typeof f.state.readExecution>>;
  };
  f.state.wrote = (frame) => {
    if ("snapshot" in frame) shown = { ...shown, ...frame.snapshot };
  };
  const reply = { id: "live", role: "assistant" as const, parts: [{ type: "text" as const, text: "Progress" }] };
  f.state.stream = async (onEvent, signal) => {
    await onEvent({ event: "ready", data: { sessionId: "s", observation: { remote: true, harnessId: "agent" } } });
    await onEvent({
      event: "patch",
      data: { op: "replace", path: "/session_status", value: { status: "in_progress", startedAt: null } },
    });
    await onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: [reply] } });
    streamed.resolve();
    if (signal && !signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await held.promise;
    await streamed.promise;
    expect(shown.messages).toEqual([reply]);
    expect(shown.streaming).toBe(true);
    expect(shown.readOnly).toBe(true);
    release.resolve();
    await f.connected;
    expect(shown.readOnly).toBe(false);
  } finally {
    release.resolve();
    f.controller.abort();
    await watching;
  }
});
