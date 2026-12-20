import { expect, test } from "bun:test";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useResourceActivity } from "./use-resource-activity";
import { useResourceActivityComposer } from "./use-resource-activity-composer";

const watch: ResourceActivityBinding["watch"] = async (_resource, input) => {
  input.onReady?.();
  await new Promise<void>((resolve) => input.signal.addEventListener("abort", () => resolve(), { once: true }));
};

test("posting shows each comment at once and saves comments in one thread in send order", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const api = createMemoryActivity();
  const resource: ResourceRef = { projectId: "project", extensionId: "notes", type: "note", id: "document" };
  const parent = await api.publish(resource, { key: "parent", kind: "comment", body: "Parent" });
  const release = Promise.withResolvers<void>();
  const sending: string[] = [];
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: {
      ...api,
      publish: async (target, input) => {
        sending.push(input.body);
        await release.promise;
        // A real save takes a round trip, so saves in send order get distinct timestamps.
        await new Promise((resolve) => setTimeout(resolve, 2));
        return api.publish(target, input);
      },
    },
    watch,
  };
  let activity!: ReturnType<typeof useResourceActivity>;
  let reply!: ReturnType<typeof useResourceActivityComposer>;
  const Fixture = () => {
    activity = useResourceActivity(workbench, binding, resource, true);
    reply = useResourceActivityComposer(workbench, binding, resource, { replyToId: parent.id });
    return null;
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<Fixture />);
    });
    act(() => reply.changeDraft({ ...reply.draft, body: "Unsent reply", key: "reply" }));
    const posts: Promise<unknown>[] = [];
    for (const body of ["First", "Second"]) {
      act(() => activity.changeDraft({ ...activity.draft, body, key: body }));
      act(() => {
        posts.push(activity.publish());
      });
      expect(activity.draft.body).toBe("");
      expect(activity.busy).toBe(false);
    }
    // The second save waits for the first, so the server records them in the order they were sent.
    expect(sending).toEqual(["First"]);
    expect(activity.items.map((entry) => entry.body)).toEqual(["Parent", "First", "Second"]);
    expect(activity.items.slice(1).every((entry) => !activity.posts.get(entry.id)?.error)).toBe(true);
    expect(reply.draft.body).toBe("Unsent reply");
    await act(async () => {
      release.resolve();
      await Promise.all(posts);
    });
    expect(sending).toEqual(["First", "Second"]);
    expect(activity.items.map((entry) => entry.body)).toEqual(["Parent", "First", "Second"]);
    expect(activity.posts.size).toBe(0);
    expect((await api.query({ resource })).items.map((entry) => entry.body).sort()).toEqual([
      "First",
      "Parent",
      "Second",
    ]);
  } finally {
    release.resolve();
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("replies to different threads and a new comment all send at once", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const api = createMemoryActivity();
  const resource: ResourceRef = { projectId: "project", extensionId: "notes", type: "note", id: "document" };
  const first = await api.publish(resource, { key: "first", kind: "comment", body: "First thread" });
  const second = await api.publish(resource, { key: "second", kind: "comment", body: "Second thread" });
  const release = Promise.withResolvers<void>();
  const sending: string[] = [];
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: {
      ...api,
      publish: async (target, input) => {
        sending.push(input.body);
        await release.promise;
        // A real save takes a round trip, so saves in send order get distinct timestamps.
        await new Promise((resolve) => setTimeout(resolve, 2));
        return api.publish(target, input);
      },
    },
    watch,
  };
  let activity!: ReturnType<typeof useResourceActivity>;
  const replies = new Map<string, ReturnType<typeof useResourceActivityComposer>>();
  const Reply = (props: { replyToId: string }) => {
    replies.set(props.replyToId, useResourceActivityComposer(workbench, binding, resource, props));
    return null;
  };
  const Fixture = () => {
    activity = useResourceActivity(workbench, binding, resource, true);
    return (
      <>
        <Reply replyToId={first.id} />
        <Reply replyToId={second.id} />
      </>
    );
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<Fixture />);
    });
    const posts: Promise<unknown>[] = [];
    for (const [id, body] of [
      [first.id, "Reply one"],
      [second.id, "Reply two"],
    ] as const) {
      const reply = replies.get(id)!;
      act(() => reply.changeDraft({ ...reply.draft, body, key: body }));
      act(() => {
        posts.push(replies.get(id)!.publish());
      });
      expect(replies.get(id)!.draft.body).toBe("");
    }
    act(() => activity.changeDraft({ ...activity.draft, body: "New comment", key: "new" }));
    act(() => {
      posts.push(activity.publish());
    });
    // Nothing waits for an earlier save: all three are in flight and already shown.
    expect(sending).toEqual(["Reply one", "Reply two", "New comment"]);
    const shown = (body: string) => activity.items.find((entry) => entry.body === body);
    expect(shown("Reply one")?.replyToId).toBe(first.id);
    expect(shown("Reply two")?.replyToId).toBe(second.id);
    expect(shown("New comment")?.replyToId).toBeUndefined();
    await act(async () => {
      release.resolve();
      await Promise.all(posts);
    });
    expect(activity.posts.size).toBe(0);
    const saved = (await api.query({ resource })).items;
    expect(saved.find((entry) => entry.body === "Reply one")?.replyToId).toBe(first.id);
    expect(saved.find((entry) => entry.body === "Reply two")?.replyToId).toBe(second.id);
    expect(saved).toHaveLength(5);
  } finally {
    release.resolve();
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a failed reply stays beside its thread with its attachments and retries without duplicating", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const api = createMemoryActivity();
  const resource: ResourceRef = { projectId: "project", extensionId: "first.owner", type: "note", id: "same" };
  const other = { ...resource, extensionId: "second.owner" };
  const parent = await api.publish(resource, { key: "parent", kind: "comment", body: "Parent" });
  let reject = true;
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: {
      ...api,
      publish: async (target, input) => {
        if (reject) throw new Error("Publication unavailable");
        return api.publish(target, input);
      },
    },
    watch,
  };
  let activity!: ReturnType<typeof useResourceActivity>;
  let reply!: ReturnType<typeof useResourceActivityComposer>;
  const Fixture = (props: { resource: ResourceRef }) => {
    activity = useResourceActivity(workbench, binding, props.resource, true);
    reply = useResourceActivityComposer(workbench, binding, props.resource, { replyToId: parent.id });
    return null;
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<Fixture resource={resource} />);
    });
    act(() => reply.changeDraft({ ...reply.draft, body: "Keep this reply", key: "reply" }));
    await act(async () => {
      await reply.attach(new File(["trace"], "trace.txt"));
    });
    await act(async () => {
      await reply.publish();
    });
    expect(reply.draft.body).toBe("");
    const failed = activity.items.find((entry) => entry.body === "Keep this reply")!;
    expect(failed.replyToId).toBe(parent.id);
    expect(failed.attachments.map((file) => file.name)).toEqual(["trace.txt"]);
    expect(activity.posts.get(failed.id)?.error).toBe("Publication unavailable");
    await act(async () => root!.update(<Fixture resource={other} />));
    expect(activity.posts.size).toBe(0);
    await act(async () => root!.update(<Fixture resource={resource} />));
    expect(activity.posts.get(failed.id)?.error).toBe("Publication unavailable");
    reject = false;
    await act(async () => {
      activity.retryPost(activity.posts.get(failed.id)!);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const saved = activity.items.filter((entry) => entry.body === "Keep this reply");
    expect(saved).toHaveLength(1);
    expect(saved[0]!.attachments.map((file) => file.name)).toEqual(["trace.txt"]);
    expect(activity.posts.size).toBe(0);
    expect((await api.query({ resource })).items.filter((entry) => entry.replyToId === parent.id)).toHaveLength(1);
  } finally {
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("discarding a failed post removes it from the feed", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const api = createMemoryActivity();
  const resource: ResourceRef = { projectId: "project", extensionId: "notes", type: "note", id: "document" };
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: {
      ...api,
      publish: async () => {
        throw new Error("Publication unavailable");
      },
    },
    watch,
  };
  let activity!: ReturnType<typeof useResourceActivity>;
  const Fixture = () => {
    activity = useResourceActivity(workbench, binding, resource, true);
    return null;
  };
  let root: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      root = create(<Fixture />);
    });
    act(() => activity.changeDraft({ ...activity.draft, body: "Never mind", key: "discard" }));
    await act(async () => {
      await activity.publish();
    });
    const [failed] = activity.items;
    expect(activity.posts.get(failed!.id)?.error).toBe("Publication unavailable");
    act(() => activity.discardPost(activity.posts.get(failed!.id)!));
    expect(activity.items).toEqual([]);
  } finally {
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
