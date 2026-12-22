import { afterEach, beforeEach, expect, test } from "bun:test";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { plannerTicketsChanged, type TicketRequestsClient, useTicketRequests } from "planner/testing";
import { Activity } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createRetainedExtensionQueryFixture } from "./retained-extension-query.fixture";

const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
beforeEach(() => {
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: Object.assign(new EventTarget(), { hidden: false }),
  });
});
afterEach(() => {
  if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
  else Reflect.deleteProperty(globalThis, "document");
});

test("ticket review requests use a retained resource query and retire callbacks with project and visibility", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const calls: { id: string; project: string; ticket?: unknown }[] = [];
  const transport = createRetainedExtensionQueryFixture({
    extensionId: "pstdio.planner",
    execute: async (command, _signal, project) => {
      calls.push({ id: command.commandId, project, ticket: command.params?.ticket });
      return { requests: [], errors: [] };
    },
  });
  const frame = transport.frame("first");
  frame.props.resource = { type: "ticket", id: "shared-id" };
  const client = createWebviewClient(frame.host) as TicketRequestsClient;
  let latest: ReturnType<typeof useTicketRequests>;
  const Probe = () => {
    latest = useTicketRequests(client, frame.props.resource!);
    return null;
  };
  const content = (mode: "visible" | "hidden") => (
    <Activity mode={mode}>
      <Probe />
    </Activity>
  );
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(content("visible"));
    });
    const first = latest!.openChat;
    const oldAnswer = latest!.answer;
    expect(calls).toEqual([
      { id: "pstdio.planner.command.review-requests.list", project: "first", ticket: "shared-id" },
    ]);
    await act(async () => {
      frame.project("second");
    });
    expect(calls.at(-1)).toEqual({
      id: "pstdio.planner.command.review-requests.list",
      project: "second",
      ticket: "shared-id",
    });
    const count = calls.length;
    await first("old-request");
    await expect(oldAnswer("old-request", { confirmed: true })).rejects.toMatchObject({ name: "AbortError" });
    expect(calls).toHaveLength(count);
    const second = latest!.openChat;
    await second("current-request");
    expect(calls.at(-1)?.project).toBe("second");
    expect(calls.at(-1)?.id).toBe("pstdio.planner.command.review-requests.open");
    await act(async () => {
      tree!.update(content("hidden"));
    });
    const hiddenCount = calls.length;
    await second("hidden-request");
    expect(calls).toHaveLength(hiddenCount);
    await act(async () => {
      tree!.update(content("visible"));
    });
    const current = latest!.openChat;
    await current("returned-request");
    expect(calls.at(-1)?.id).toBe("pstdio.planner.command.review-requests.open");
  } finally {
    await act(async () => {
      tree?.unmount();
    });
    createWebviewClient(frame.host).queries.dispose();
    transport.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a new pending request reopens a previously empty last page and a lost save response is reconciled", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let total = 26;
  let stored = false;
  let writes = 0;
  const transport = createRetainedExtensionQueryFixture({
    extensionId: "pstdio.planner",
    execute: async (command) => {
      if (command.commandId.endsWith(".review")) {
        writes++;
        throw new Error("Missing acknowledgement");
      }
      if (command.commandId.endsWith(".review-requests.read")) {
        return {
          id: "question",
          ticketId: "ticket",
          state: stored ? "answered" : "open",
          outcome: stored ? { kind: "answered", response: { confirmed: true } } : null,
        };
      }
      return { requests: [], errors: [], total };
    },
  });
  const frame = transport.frame("first");
  frame.props.resource = { type: "ticket", id: "ticket" };
  const client = createWebviewClient(frame.host) as TicketRequestsClient;
  let latest: ReturnType<typeof useTicketRequests>;
  const Probe = () => {
    latest = useTicketRequests(client, frame.props.resource!, true);
    return null;
  };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    const change = (count: number) =>
      act(async () => {
        total = count;
        transport.emit(`pstdio.planner.event.${plannerTicketsChanged.id}`, "first", ["ticket"]);
      });
    await act(async () => latest!.setOffset(25));
    await change(25);
    expect(latest!.offset).toBe(0);
    await change(26);
    await act(async () => latest!.setOffset(25));
    expect(latest!.offset).toBe(25);
    await act(async () => {
      await expect(latest!.answer("question", { confirmed: true })).rejects.toThrow("Missing acknowledgement");
      stored = true;
      await latest!.answer("question", { confirmed: true });
    });
    expect(writes).toBe(2);
  } finally {
    await act(async () => tree?.unmount());
    client.queries.dispose();
    transport.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
