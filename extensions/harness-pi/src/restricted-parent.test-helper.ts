import type { HarnessContext } from "@pstdio/sdk/extensions";
import { createPiHarness } from "./harness";

const session = await createPiHarness().start({ projectId: "parent-loss-fixture" } as HarnessContext, {
  sessionId: "parent-loss-fixture",
  prompt: "Synthetic parent-loss inference",
  model: "fixture/test",
  params: { thinking: "off" },
  restriction: { kind: "prompt-only-v1", deadline: new Date(Date.now() + 10000).toISOString(), maxOutputBytes: 1024 },
  events: { getMessages: () => [], push() {} },
});
console.log(JSON.stringify({ pid: session.pid }));
await session.done;
