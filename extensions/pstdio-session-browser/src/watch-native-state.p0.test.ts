import { expect, test } from "bun:test";
import type { HarnessCommandState } from "@pstdio/sdk/extensions";
import { saveNativeSubmission } from "./native-submission";
import { readSnapshot } from "./snapshot";
import { watchConversation } from "./watch";
import { createWatchObservationFixture } from "./watch-observation.test-fixture";

test("a submitted native input cannot erase a newer native mode while its separate harness hint is pending", async () => {
  const f = createWatchObservationFixture();
  let modes: HarnessCommandState["modes"] = [];
  f.ctx.sessions.getHarnessCommands = async () => ({
    harnessId: "agent",
    commands: [{ name: "/goal", description: "Set a goal" }],
    modes,
    slashCommands: true,
  });
  const resource = { type: "session", id: "s" };
  const watching = watchConversation(f.ctx, resource);
  try {
    await f.connected;
    const goal = {
      id: "goal",
      label: "Goal",
      description: "Finish the release notes",
      state: "active",
      confirmation: { id: "approve-goal", title: "Approve goal", actionId: "approve" },
      actions: [{ id: "approve", label: "Approve" }],
    };
    modes = [goal];
    let displayed = await readSnapshot(f.ctx, resource, undefined, { messages: false });
    expect(displayed.harness?.modes).toEqual([goal]);
    const decisions = displayed.decisions;
    expect(decisions).toHaveLength(1);
    const updated = Promise.withResolvers<void>();
    f.state.wrote = (frame) => {
      if (!("snapshot" in frame)) return;
      displayed = { ...displayed, ...frame.snapshot };
      updated.resolve();
    };
    await saveNativeSubmission(
      f.ctx,
      "s",
      {
        draft: { text: "Finish the release notes", attachments: [], values: {} },
        operation: { kind: "command", text: "/goal Finish the release notes" },
      },
      null,
      false,
    );
    await updated.promise;
    expect(displayed.harness?.modes).toEqual([goal]);
    expect(displayed.decisions).toEqual(decisions);
  } finally {
    f.controller.abort();
    await watching;
  }
});
