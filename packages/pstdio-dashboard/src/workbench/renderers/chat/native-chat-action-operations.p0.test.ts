import { expect, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { type ChatRendererAction, createScopedQueryClient } from "@pstdio/sdk/extensions";
import { createChatActionOperations } from "../../extension-host/contributions/chat-action-operations";
import { createChatSession } from "../../extension-host/contributions/chat-session";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { projectQueuedFollowUps } from "./native-chat-queue";

const queue = [
  { id: "position-1", position: 1, revision: "r1", prompt: "First" },
  { id: "position-2", position: 2, revision: "r2", prompt: "Second" },
];
const session = { type: "session", extensionId: "pstdio", projectId: "project", id: "session" };

test("another drag uses the first move receipt when the watch still shows the old order", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const [first, second] = queue;
  const third = { id: "position-3", position: 3, revision: "r3", prompt: "Third" };
  const original = [first, second, third];
  const moved = [
    { ...second, id: first.id, position: first.position },
    { ...first, id: second.id, position: second.position },
    third,
  ];
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<{ snapshot: { queuedFollowUps: typeof original } }>();
  const operations = createChatActionOperations(queries, session, "project");
  const chat = createChatSession({
    initial: { queuedFollowUps: original },
    query: async () => ({}),
    actionOperations: operations,
    action: async (action) => {
      if (action.type !== "queue") throw new Error("Expected a queue move");
      if (action.item.revision === second.revision) {
        started.resolve();
        return response.promise;
      }
      expect(action.item).toEqual(moved[1]);
      expect(action.target).toEqual(third);
      return {};
    },
  });
  const move = {
    type: "queue" as const,
    operation: "move" as const,
    values: {},
    attachments: [],
  };
  const firstDrop = chat.run({ ...move, item: second, target: first, placement: "before", direction: "up" });
  try {
    await started.promise;
    const secondDrop = chat.run({
      ...move,
      item: first,
      target: third,
      placement: "after",
      direction: "down",
    });
    const preview = () =>
      projectQueuedFollowUps(chat.getSnapshot().queuedFollowUps ?? [], operations.getSnapshot()).map(
        ({ prompt }) => prompt,
      );
    chat.accept({ revision: 1, snapshot: { queuedFollowUps: original } });
    expect(preview()).toEqual([second.prompt, third.prompt, first.prompt]);
    chat.accept({ revision: 2, snapshot: { queuedFollowUps: moved } });
    expect(preview()).toEqual([second.prompt, third.prompt, first.prompt]);
    response.resolve({ snapshot: { queuedFollowUps: moved } });
    await firstDrop;
    await secondDrop;
  } finally {
    response.resolve({ snapshot: { queuedFollowUps: moved } });
    await chat.dispose();
    queries.dispose();
  }
});

test("a queue acknowledgement advances an unchanged watch but preserves a newer queue", async () => {
  const moved = [queue[1]!, queue[0]!];
  const unchanged = [...queue];
  const newer = [{ ...queue[0]!, prompt: "Edited elsewhere", revision: "newer" }, queue[1]!];
  const withDelivery = [queue[0]!, { ...queue[1]!, steeringDelivery: { id: "held", runStartedAt: "run" } }];
  for (const watched of [unchanged, newer, withDelivery]) {
    const response = Promise.withResolvers<{ snapshot: { queuedFollowUps: typeof queue } }>();
    const started = Promise.withResolvers<void>();
    const chat = createChatSession({
      initial: { queuedFollowUps: queue },
      query: async () => ({}),
      action: () => {
        started.resolve();
        return response.promise;
      },
    });
    try {
      const move = chat.run({
        type: "queue",
        operation: "move",
        item: queue[1]!,
        target: queue[0]!,
        placement: "before",
        direction: "up",
        values: {},
        attachments: [],
      });
      await started.promise;
      chat.accept({ revision: 1, snapshot: { queuedFollowUps: watched } });
      response.resolve({ snapshot: { queuedFollowUps: moved } });
      await move;
      expect(chat.getSnapshot().queuedFollowUps).toEqual(watched === unchanged ? moved : watched);
    } finally {
      response.resolve({ snapshot: { queuedFollowUps: moved } });
      await chat.dispose();
    }
  }
});

test("queue reordering shares its immediate display and restores the acknowledged rows after a lost response", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const first = createChatActionOperations(queries, session, "project");
  const peer = createChatActionOperations(queries, session, "project");
  const other = createChatActionOperations(queries, { ...session, id: "other" }, "project");
  const transport = Promise.withResolvers<never>();
  const move: ChatRendererAction = {
    type: "queue",
    operation: "move",
    direction: "up",
    item: queue[1]!,
    attachments: [],
    values: {},
  };
  let writes = 0;
  const execute = () => {
    writes++;
    return transport.promise;
  };
  try {
    const attempted = first.run(move, undefined, execute);
    const saving = { id: "pending", prompt: "Next", sending: true };
    expect(projectQueuedFollowUps([...queue, saving], peer.getSnapshot())).toEqual([queue[1], queue[0], saving]);
    expect(other.getSnapshot()).toEqual([]);
    const newer = [queue[0]!, { ...queue[1]!, revision: "newer" }];
    expect(projectQueuedFollowUps(newer, peer.getSnapshot())).toBe(newer);
    expect(await peer.run({ type: "stop" }, 1, async () => "Stop acknowledged")).toBe("Stop acknowledged");
    transport.reject(new PstdioConnectionError(new Error("Queue response lost")));
    await expect(attempted).rejects.toThrow();
    expect(peer.getSnapshot()[0]?.status).toBe("unknown");
    expect(projectQueuedFollowUps(queue, peer.getSnapshot())).toBe(queue);
    expect(writes).toBe(1);
    const operations = getWorkbenchOperations(queries);
    expect(operations.getSnapshot().recovery[0]).toMatchObject({ canCheck: false, draft: { prompt: "Second" } });
    operations.discard(operations.getSnapshot().recovery[0]!.id);
    expect(peer.getSnapshot()).toEqual([]);
  } finally {
    queries.dispose();
  }
});

test("a different approval or active run can proceed while an earlier action is unresolved", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const lost = async () => {
    throw new PstdioConnectionError(new Error("Response lost"));
  };
  const accepted = async () => "accepted";
  try {
    const approval = { type: "approve" as const, id: "original", choice: "approve" };
    await expect(actions.run(approval, 1, lost)).rejects.toThrow();
    await expect(actions.run(approval, 1, accepted)).rejects.toThrow("still pending");
    expect(await actions.run({ ...approval, id: "next" }, 1, accepted)).toBe("accepted");
    await expect(actions.run({ type: "stop" }, 1, lost)).rejects.toThrow();
    await expect(actions.run({ type: "stop" }, 1, accepted)).rejects.toThrow("still pending");
    expect(await actions.run({ type: "stop" }, 2, accepted)).toBe("accepted");
  } finally {
    queries.dispose();
  }
});

test("quick queue changes show at once and run one after another without locking the queue", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const remove = (item: (typeof queue)[number]): ChatRendererAction => ({
    type: "queue",
    operation: "remove",
    item,
    attachments: [],
    values: {},
  });
  const first = Promise.withResolvers<void>();
  const order: string[] = [];
  try {
    const removingFirst = actions.run(remove(queue[0]!), undefined, async () => {
      order.push("first");
      await first.promise;
    });
    const removingSecond = actions.run(remove(queue[1]!), undefined, async () => {
      order.push("second");
    });
    expect(projectQueuedFollowUps(queue, actions.getSnapshot())).toEqual([]);
    await new Promise((done) => setTimeout(done, 0));
    expect(order).toEqual(["first"]);
    first.resolve();
    await Promise.all([removingFirst, removingSecond]);
    expect(order).toEqual(["first", "second"]);
    expect(actions.getSnapshot()).toEqual([]);
  } finally {
    queries.dispose();
  }
});

test("a second change to a moved message is sent against the queue the move returned", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  let confirmed = [...queue];
  const move: ChatRendererAction = {
    type: "queue",
    operation: "move",
    direction: "up",
    item: queue[1]!,
    attachments: [],
    values: {},
  };
  const remove: ChatRendererAction = {
    type: "queue",
    operation: "remove",
    item: queue[1]!,
    attachments: [],
    values: {},
  };
  const sent: ChatRendererAction[] = [];
  try {
    const moving = actions.run(
      move,
      undefined,
      async (action) => {
        sent.push(action);
        // Moving a request changes its position and preserves the payload revision.
        confirmed = [
          { ...queue[1]!, id: "position-1", position: 1 },
          { ...queue[0]!, id: "position-2", position: 2 },
        ];
      },
      () => confirmed,
    );
    const removing = actions.run(
      remove,
      undefined,
      async (action) => void sent.push(action),
      () => confirmed,
    );
    await Promise.all([moving, removing]);
    expect(sent[1]).toMatchObject({ operation: "remove", item: { prompt: "Second", position: 1, revision: "r2" } });
  } finally {
    queries.dispose();
  }
});

test("changes waiting behind a lost queue response are refused instead of hanging", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const remove = (item: (typeof queue)[number]): ChatRendererAction => ({
    type: "queue",
    operation: "remove",
    item,
    attachments: [],
    values: {},
  });
  let writes = 0;
  try {
    const lost = actions.run(remove(queue[0]!), undefined, async () => {
      writes++;
      throw new PstdioConnectionError(new Error("Queue response lost"));
    });
    const waiting = actions.run(remove(queue[1]!), undefined, async () => {
      writes++;
    });
    const [lostResult, waitingResult] = await Promise.allSettled([lost, waiting]);
    expect(lostResult.status).toBe("rejected");
    expect(waitingResult).toMatchObject({
      status: "rejected",
      reason: expect.objectContaining({
        message: expect.stringContaining("An earlier queue change did not go through"),
      }),
    });
    expect(writes).toBe(1);
    expect(projectQueuedFollowUps(queue, actions.getSnapshot())).toEqual(queue);
  } finally {
    queries.dispose();
  }
});

test("creating a queue item from a message that has left the queue is sent as is", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const gone = { id: "position-9", position: 9, revision: "r9", prompt: "Steered away" };
  const create: ChatRendererAction = {
    type: "queue",
    operation: "create",
    item: gone,
    prompt: "Retained edit",
    attachments: [],
    values: {},
  };
  const sent: ChatRendererAction[] = [];
  const held = Promise.withResolvers<void>();
  try {
    const first = actions.run(
      { type: "queue", operation: "remove", item: queue[0]!, attachments: [], values: {} },
      undefined,
      () => held.promise,
      () => queue,
    );
    const creating = actions.run(
      create,
      undefined,
      async (action) => void sent.push(action),
      () => queue,
    );
    held.resolve();
    await Promise.all([first, creating]);
    expect(sent).toEqual([create]);
  } finally {
    queries.dispose();
  }
});

test("combining queued messages previews the saved order and attachments and rolls back a rejected write", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const shared = { id: "shared", name: "Shared" };
  const file = { id: "file", name: "File" };
  const first = { ...queue[0]!, attachments: [shared, file] };
  const second = { ...queue[1]!, attachments: [shared] };
  const saved = [first, second];
  const held = Promise.withResolvers<never>();
  const request = actions.run(
    { type: "queue", operation: "combine", item: first, target: second, attachments: [], values: {} },
    undefined,
    () => held.promise,
  );
  try {
    expect(projectQueuedFollowUps(saved, actions.getSnapshot())).toEqual([
      { ...second, prompt: "First\n\nSecond", attachments: [shared, file] },
    ]);
    const confirmed = [{ ...second, prompt: "First\n\nSecond", attachments: [shared, file], revision: "combined" }];
    expect(projectQueuedFollowUps(confirmed, actions.getSnapshot())).toBe(confirmed);
    const changedTarget = [first, { ...second, revision: "changed" }];
    expect(projectQueuedFollowUps(changedTarget, actions.getSnapshot())).toBe(changedTarget);
  } finally {
    held.reject(new Error("Queue changed"));
    await expect(request).rejects.toThrow("Queue changed");
    expect(projectQueuedFollowUps(saved, actions.getSnapshot())).toEqual(saved);
    queries.dispose();
  }
});

test("a stale removal waiting behind a combine cannot delete an identical surviving request", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const [first, second] = queue;
  const duplicate = { ...second!, id: "position-3", position: 3, revision: "duplicate" };
  let saved = [...queue, duplicate];
  try {
    const combining = actions.run(
      { type: "queue", operation: "combine", item: first!, target: second!, attachments: [], values: {} },
      undefined,
      async () => {
        saved = [{ ...second!, prompt: "First\n\nSecond", revision: "combined" }, duplicate];
      },
      () => saved,
    );
    let removed = false;
    const removing = actions.run(
      { type: "queue", operation: "remove", item: second!, attachments: [], values: {} },
      undefined,
      async () => {
        removed = true;
      },
      () => saved,
    );
    await combining;
    await expect(removing).rejects.toThrow("The queue changed");
    expect(removed).toBe(false);
  } finally {
    queries.dispose();
  }
});

test("removal of a projected merge target uses the acknowledged revision even with identical rows", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const [first, second] = queue;
  const duplicate = { ...second!, id: "position-3", position: 3, revision: "duplicate" };
  const projected = { ...second!, prompt: "First\n\nSecond" };
  const combined = { ...projected, revision: "combined" };
  let saved = [...queue, duplicate];
  const removingStarted = Promise.withResolvers<ChatRendererAction>();
  const keepRemoving = Promise.withResolvers<void>();
  try {
    const combining = actions.run(
      { type: "queue", operation: "combine", item: first!, target: second!, attachments: [], values: {} },
      undefined,
      async () => {
        saved = [combined, duplicate];
        return { snapshot: { queuedFollowUps: saved } };
      },
      () => saved,
    );
    const removing = actions.run(
      { type: "queue", operation: "remove", item: projected, attachments: [], values: {} },
      undefined,
      async (action) => {
        removingStarted.resolve(action);
        await keepRemoving.promise;
        return action;
      },
      () => saved,
    );
    await combining;
    try {
      expect(await removingStarted.promise).toMatchObject({ type: "queue", operation: "remove", item: combined });
      expect(projectQueuedFollowUps(saved, actions.getSnapshot())).toEqual([duplicate]);
    } finally {
      keepRemoving.resolve();
      await removing;
    }
  } finally {
    queries.dispose();
  }
});

test("an interleaved move follows the original revision across identical requests", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const rows = [1, 2, 3].map((position) => ({
    id: String(position),
    position,
    revision: `original-${position}`,
    prompt: "Same",
  }));
  const [first, second, third] = rows;
  let saved = rows;
  try {
    const moving = actions.run(
      { type: "queue", operation: "move", item: first!, direction: "down", attachments: [], values: {} },
      undefined,
      async () => {
        // Another client moved the third request into the locally predicted slot before our read.
        saved = [second!, third!, first!].map((row, i) => ({ ...row, id: String(i + 1), position: i + 1 }));
      },
      () => saved,
    );
    const removing = actions.run(
      { type: "queue", operation: "remove", item: first!, attachments: [], values: {} },
      undefined,
      async (action) => action,
      () => saved,
    );
    await moving;
    expect(await removing).toMatchObject({ operation: "remove", item: { position: 3, revision: first!.revision } });
  } finally {
    queries.dispose();
  }
});

test("a deferred steer keeps the captured run when a new response starts", async () => {
  const queries = createScopedQueryClient({ runtimeId: "dashboard", extensionId: "pstdio" });
  const actions = createChatActionOperations(queries, session, "project");
  const item = { ...queue[1]!, activeRunStartedAt: "first-run" };
  let saved = [item, { ...queue[0]!, activeRunStartedAt: "first-run" }];
  try {
    const removing = actions.run(
      { type: "queue", operation: "remove", item: queue[0]!, attachments: [], values: {} },
      undefined,
      async () => {
        saved = [{ ...item, activeRunStartedAt: "second-run" }];
      },
      () => saved,
    );
    const steering = actions.run(
      { type: "queue", operation: "steer", item, attachments: [], values: {} },
      undefined,
      async (action) => action,
      () => saved,
    );
    await removing;
    expect(await steering).toMatchObject({ operation: "steer", item: { activeRunStartedAt: "first-run" } });
  } finally {
    queries.dispose();
  }
});
