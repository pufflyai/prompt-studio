import { expect, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type TreeViewSection } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { getWorkbenchQueries } from "../../model/workbench-queries";
import { useTreeMovement } from "./use-tree-movement";

const sections: TreeViewSection[] = [
  {
    id: "nodes",
    nodes: [
      { id: "source", label: "Scope draft", canDrag: true },
      { id: "target", label: "Folder", collapsible: true, canDrop: true, children: [] },
    ],
  },
];

test("two tree placements preview the same move and retain recovery if its response is lost", async () => {
  const workbench = createWorkbench();
  const operations = getWorkbenchOperations(getWorkbenchQueries(workbench));
  const started = Promise.withResolvers<void>();
  const lost = Promise.withResolvers<void>();
  const calls: string[] = [];
  let first!: ReturnType<typeof useTreeMovement>;
  let peer!: ReturnType<typeof useTreeMovement>;
  let renderer: ReactTestRenderer | undefined;
  const Probe = ({ second }: { second?: boolean }) => {
    const movement = useTreeMovement({
      workbench,
      projectId: "project",
      scope: "same-root",
      body: sections,
      childrenByNodeId: {},
      canMove: () => true,
      onError: () => undefined,
      read: { key: "query", refresh: () => {} },
      async persist(source) {
        calls.push(source);
        started.resolve();
        await lost.promise;
        throw new PstdioConnectionError(new Error("Response lost"));
      },
    });
    if (second) peer = movement;
    else first = movement;
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    await act(async () => {
      renderer = create(
        <>
          <Probe />
          <Probe second />
        </>,
      );
    });
    await act(async () => {
      first.moveNode!("source", "target");
      await started.promise;
    });
    const withMove = [{ id: "nodes", nodes: [{ id: "target", children: [{ id: "source" }] }] }];
    expect(first.body).toMatchObject(withMove);
    expect(peer.body).toMatchObject(withMove);
    await act(async () => {
      lost.resolve();
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
    expect(first.body).toEqual(sections);
    expect(peer.body).toEqual(sections);
    expect(operations.getSnapshot().recovery[0]).toMatchObject({
      status: "unknown",
      draft: { sourceId: "source", targetId: "target", position: "inside" },
    });
    await act(async () => void peer.moveNode!("source", "target"));
    expect(calls).toEqual(["source"]);
  } finally {
    lost.resolve();
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a move's preview gives way to the refreshed tree, even when it arrives under the same read before the save resolves", async () => {
  const workbench = createWorkbench();
  const saved = Promise.withResolvers<void>();
  const refreshed = Promise.withResolvers<void>();
  // Unpinning the last pinned session: the provider answers with an empty-state row the preview cannot know.
  const before: TreeViewSection[] = [
    { id: "pinned", nodes: [{ id: "session", label: "Plan", canDrag: true }] },
    { id: "history", nodes: [{ id: "today", label: "Today", canDrop: true, canReorder: false }] },
  ];
  const after: TreeViewSection[] = [
    { id: "pinned", nodes: [{ id: "empty", label: "No pinned sessions", rowVariant: "empty-state" }] },
    before[1]!,
  ];
  let movement!: ReturnType<typeof useTreeMovement>;
  let deliver!: (read: { body: TreeViewSection[]; revision: symbol }) => void;
  let renderer: ReactTestRenderer | undefined;
  const Probe = () => {
    const [read, setRead] = useState({ body: before, revision: Symbol("first") });
    deliver = setRead;
    movement = useTreeMovement({
      workbench,
      projectId: "project",
      scope: "sessions",
      body: read.body,
      revision: read.revision,
      childrenByNodeId: {},
      canMove: () => true,
      onError: () => undefined,
      read: {
        key: "sessions",
        async refresh() {
          // A background refresh replaces the body under the same read.
          deliver({ body: after, revision: read.revision });
          await refreshed.promise;
        },
      },
      async persist() {
        await saved.promise;
        return true;
      },
    });
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    await act(async () => {
      renderer = create(<Probe />);
    });
    await act(async () => void movement.moveNode!("session", "today", "after"));
    expect(movement.body[0]?.nodes).toEqual([]);
    // The refreshed read commits while the save is still settling.
    await act(async () => {
      saved.resolve();
      await tick();
    });
    await act(async () => {
      refreshed.resolve();
      await tick();
    });
    expect(movement.body).toEqual(after);
  } finally {
    saved.resolve();
    refreshed.resolve();
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
