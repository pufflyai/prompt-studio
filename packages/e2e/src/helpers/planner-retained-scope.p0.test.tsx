import { afterEach, beforeEach, expect, test } from "bun:test";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { type TicketRequestsClient, usePlan, useTicketRequests } from "planner/testing";
import { Activity, createElement } from "react";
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

const fixture = () => {
  const calls: string[] = [];
  let account = "one";
  const transport = createRetainedExtensionQueryFixture({
    extensionId: "pstdio.planner",
    async execute(command, _signal, project) {
      const scope = `${project}/${account}`;
      calls.push(`${scope}:${command.commandId}`);
      return {
        projectId: scope,
        revision: scope,
      };
    },
  });
  const frame = transport.frame("a");
  frame.authority(account, "https://manager.test");
  return {
    host: frame.host,
    calls,
    listeners: {
      get size() {
        return [...frame.listeners.values()].reduce((sum, group) => sum + group.size, 0);
      },
    },
    select: async (projectId: string, nextAccount = "one") =>
      act(async () => {
        frame.project(projectId);
        if (account !== nextAccount) {
          account = nextAccount;
          frame.authority(account, "https://manager.test");
        }
      }),
    dispose: () => {
      transport.dispose();
    },
  };
};

test("the production timeline hook follows project props and reuses a clean warm plan", async () => {
  const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const f = fixture();
  let latest: ReturnType<typeof usePlan>;
  const Probe = () => {
    latest = usePlan(f.host as Parameters<typeof usePlan>[0]);
    return createElement("span", null, String(latest.plan?.projectId ?? ""));
  };
  let tree: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    expect(latest!.plan?.projectId).toBe("a/one");
    await f.select("b");
    expect(latest!.plan?.projectId).toBe("b/one");
    await f.select("a");
    expect(latest!.plan?.projectId).toBe("a/one");
    expect(f.calls).toHaveLength(2);
  } finally {
    await act(async () => tree?.unmount());
    latest!.client.queries.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
  expect(f.listeners.size).toBe(0);
  f.dispose();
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
