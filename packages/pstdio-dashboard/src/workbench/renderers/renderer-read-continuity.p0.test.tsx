import { afterEach, beforeEach, expect, jest, test } from "bun:test";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import type { CollectionPage } from "@pstdio/sdk/extensions";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench } from "../model";
import { useRendererPages } from "./use-renderer-pages";
import { useRendererRead } from "./use-renderer-read";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previousEnvironment = environment.IS_REACT_ACT_ENVIRONMENT;
let renderer: ReactTestRenderer | undefined;
let workbench: ReturnType<typeof createWorkbench>;
beforeEach(() => {
  workbench = createWorkbench();
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  await workbench.dispose();
  environment.IS_REACT_ACT_ENVIRONMENT = previousEnvironment;
});

test("a visible view reports a stalled initial read even after receiving partial data", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const rows = Promise.withResolvers<string>();
  const Capture = () => {
    useRendererRead({
      workbench,
      ownerKey: "board",
      queryKey: "board",
      notice: { title: "Tickets" },
      load: (_signal, publish) => {
        publish("partial");
        return rows.promise;
      },
    });
    return null;
  };
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    expect(workbench.notifications.listNotifications()).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(workbench.notifications.listNotifications()).toMatchObject([
      { level: "warning", title: "Waiting for Tickets" },
    ]);
    await act(async () => rows.resolve("loaded"));
    expect(workbench.notifications.listNotifications()).toHaveLength(0);
  } finally {
    jest.useRealTimers();
    rows.resolve("loaded");
  }
});

test("a failed view read is surfaced and its notice is removed when the view is hidden", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const Capture = ({ visible }: { visible: boolean }) => {
    useRendererRead({
      workbench,
      ownerKey: "board",
      queryKey: "board",
      notice: visible ? { title: "Tickets" } : undefined,
      load: () => {
        throw new Error("The connection was closed.");
      },
    });
    return null;
  };
  await act(async () => {
    renderer = create(<Capture visible />);
  });
  expect(workbench.notifications.listNotifications()).toMatchObject([
    { level: "error", title: "Couldn’t load Tickets" },
  ]);
  await act(async () => renderer!.update(<Capture visible={false} />));
  expect(workbench.notifications.listNotifications()).toHaveLength(0);
});

test("dismissing a stalled view does not mute a different read in the same placement", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  const rows = Promise.withResolvers<string>();
  const Capture = ({ readKey }: { readKey: string }) => {
    useRendererRead({
      workbench,
      ownerKey: "board",
      queryKey: readKey,
      notice: { title: "Tickets" },
      load: () => rows.promise,
    });
    return null;
  };
  try {
    await act(async () => {
      renderer = create(<Capture readKey="first" />);
    });
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    const [first] = workbench.notifications.listNotifications();
    expect(first?.title).toBe("Waiting for Tickets");
    workbench.notifications.dismiss(first.id);
    await act(async () => renderer!.update(<Capture readKey="second" />));
    expect(workbench.notifications.listNotifications()).toHaveLength(0);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    const [second] = workbench.notifications.listNotifications();
    expect(second?.title).toBe("Waiting for Tickets");
    expect(second.id).not.toBe(first.id);
  } finally {
    jest.useRealTimers();
    rows.resolve("loaded");
  }
});

test("a loaded view keeps its data and reports a transport failure across automatic and explicit retries", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  let unavailable = false;
  const retryResult = Promise.withResolvers<string>();
  let explicitRetry = false;
  let read: ReturnType<typeof useRendererRead<string>> | undefined;
  const Capture = () => {
    read = useRendererRead({
      workbench,
      ownerKey: "board",
      queryKey: "board",
      sourceId: "tickets",
      notice: { title: "Tickets" },
      load: () => {
        if (unavailable) throw new PstdioConnectionError(new Error("Connection lost"));
        return explicitRetry ? retryResult.promise : "loaded";
      },
    });
    return null;
  };
  try {
    await act(async () => {
      renderer = create(<Capture />);
    });
    unavailable = true;
    await act(async () => workbench.views.reads.invalidate("tickets"));
    for (let second = 0; second < 5; second++) {
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
    }
    expect(read?.value).toBe("loaded");
    expect(read?.error).toBeUndefined();
    expect(workbench.notifications.listNotifications()).toMatchObject([{ title: "Waiting for Tickets" }]);
    unavailable = false;
    explicitRetry = true;
    await act(async () => {
      void read?.retry();
    });
    expect(workbench.notifications.listNotifications()).toMatchObject([{ title: "Waiting for Tickets" }]);
    await act(async () => {
      retryResult.resolve("reloaded");
    });
    expect(workbench.notifications.listNotifications()).toHaveLength(0);
  } finally {
    retryResult.resolve("reloaded");
    jest.useRealTimers();
  }
});

test("mutation reconciliation keeps the loaded view interactive while fresh rows arrive", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let read: ReturnType<typeof useRendererRead<string>> | undefined;
  let calls = 0;
  const refreshed = Promise.withResolvers<string>();
  const Capture = () => {
    read = useRendererRead({
      workbench,
      ownerKey: "board",
      queryKey: "board",
      load: async () => (++calls === 1 ? "before" : refreshed.promise),
    });
    return null;
  };
  await act(async () => {
    renderer = create(<Capture />);
  });
  await act(async () => {
    await read!.mutate(
      (value) => value,
      async () => {},
    );
  });
  const reconciling = { value: read!.value, loading: read!.loading };
  await act(async () => {
    refreshed.resolve("after");
  });
  expect(reconciling).toEqual({ value: "before", loading: false });
  expect(read!.value).toBe("after");
});

test("automatic shared reads keep their original scope when the first presenter changes queries", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const values: Record<string, ReturnType<typeof useRendererRead<string>>> = {};
  const calls: string[] = [];
  const Capture = ({ name, query }: { name: string; query: string }) => {
    values[name] = useRendererRead({
      workbench,
      ownerKey: name,
      queryKey: query,
      sourceId: "shared",
      load: () => {
        calls.push(query);
        return query;
      },
    });
    return null;
  };
  const content = (first: string) => (
    <>
      <Capture name="first" query={first} />
      <Capture name="peer" query="a" />
    </>
  );
  await act(async () => {
    renderer = create(content("a"));
  });
  await act(async () => renderer!.update(content("b")));
  await act(async () => workbench.views.reads.invalidate("shared"));
  expect(values.first.value).toBe("b");
  expect(values.peer.value).toBe("a");
  expect(calls.filter((query) => query === "a")).toHaveLength(2);
  expect(calls.filter((query) => query === "b")).toHaveLength(2);
});

test("a presenter moved to another core cannot supply that core's loader to its surviving peer", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const other = createWorkbench();
  const values: Record<string, ReturnType<typeof useRendererRead<string>>> = {};
  const Capture = ({ name, core }: { name: string; core: typeof workbench }) => {
    values[name] = useRendererRead<string>({
      workbench: core,
      ownerKey: name,
      queryKey: "same",
      sourceId: "shared",
      load: () => (core === workbench ? "a" : "b"),
    });
    return null;
  };
  const content = (movable: typeof workbench) => (
    <>
      <Capture name="peer" core={workbench} />
      <Capture name="movable" core={movable} />
    </>
  );
  try {
    await act(async () => {
      renderer = create(content(workbench));
    });
    await act(async () => renderer!.update(content(other)));
    await act(async () => workbench.views.reads.invalidate("shared"));
    expect(values.peer.value).toBe("a");
    expect(values.movable.value).toBe("b");
  } finally {
    await act(async () => renderer?.unmount());
    renderer = undefined;
    await other.dispose();
  }
});

test("successful equal rows clear the prior refresh error in every duplicate view", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const values: Record<string, ReturnType<typeof useRendererRead<string>>> = {};
  let failed = false;
  const Capture = ({ name }: { name: string }) => {
    values[name] = useRendererRead({
      workbench,
      ownerKey: name,
      queryKey: "same",
      load: async () => {
        if (failed) throw new Error("transient failure");
        return "unchanged";
      },
    });
    return null;
  };
  await act(async () => {
    renderer = create(
      <>
        <Capture name="one" />
        <Capture name="two" />
      </>,
    );
  });
  failed = true;
  await act(async () => {
    await values.one.retry();
  });
  expect(values.one.error).toBe("transient failure");
  expect(values.two.error).toBe("transient failure");
  failed = false;
  await act(async () => {
    await values.one.retry();
  });
  expect(values.one.error).toBeUndefined();
  expect(values.two.error).toBeUndefined();
  expect(values.two.value).toBe("unchanged");
});

test("duplicate and warm tables adopt cursor navigation from their accepted shared rows", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const pages: Record<string, ReturnType<typeof useRendererPages<{ id: string }>>> = {};
  const values: Record<string, ReturnType<typeof useRendererRead<Page>>> = {};
  type Page = {
    rows: { id: string }[];
    page?: CollectionPage;
    position: ReturnType<typeof useRendererPages>["request"];
  };
  let calls = 0;
  const Capture = ({ name }: { name: string }) => {
    const page = useRendererPages<{ id: string }>({ identity: "table", scope: "same", fields: ["name"] });
    pages[name] = page;
    values[name] = useRendererRead<Page>({
      workbench,
      ownerKey: name,
      queryKey: "table",
      sourceId: "table",
      refreshKey: page.refreshKey,
      onAccept: page.accept,
      load: (signal) =>
        page.load(async (request) => {
          calls++;
          return {
            rows: [{ id: `row-${request.offset}` }],
            page: { revision: "r1", cursor: `next-${request.offset}`, total: 100, filteredTotal: 100, groups: [] },
          };
        }, signal),
    });
    return null;
  };
  await act(async () => {
    renderer = create(
      <>
        <Capture name="one" />
        <Capture name="two" />
      </>,
    );
  });
  expect(calls).toBe(1);
  await act(async () => {
    for (const name of ["one", "two"])
      pages[name].controls(values[name].value?.page, false, true, values[name].value?.position)?.onPageChange(1);
  });
  expect([pages.one.pageIndex, pages.two.pageIndex]).toEqual([1, 1]);
  expect(calls).toBe(2);
  await act(async () => renderer?.unmount());
  await act(async () => {
    renderer = create(<Capture name="one" />);
  });
  expect(calls).toBe(2);
  await act(async () => {
    pages.one.controls(values.one.value?.page, false, true, values.one.value?.position)?.onPageChange(1);
  });
  expect(pages.one.pageIndex).toBe(1);
  expect(calls).toBe(2);
});

test.each([
  false,
  true,
])("an acknowledged save reads once after acknowledgement (closed presentation: %s)", async (closed) => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const saved = Promise.withResolvers<void>();
  let current: ReturnType<typeof useRendererRead<string>> | undefined;
  let server = "before";
  let calls = 0;
  const Capture = () => {
    current = useRendererRead({
      workbench,
      ownerKey: "notes",
      queryKey: "notes",
      sourceId: "notes",
      load: async () => {
        calls++;
        return server;
      },
    });
    return null;
  };
  await act(async () => {
    renderer = create(<Capture />);
  });
  expect(current?.value).toBe("before");
  let saving: Promise<void> | undefined;
  await act(async () => {
    saving = current?.mutate(
      () => "preview",
      () => saved.promise,
    );
  });
  expect(current?.value).toBe("preview");
  await act(async () => {
    workbench.views.reads.invalidate("notes");
  });
  expect(calls).toBe(1);
  if (closed) await act(async () => renderer?.unmount());
  server = "accepted";
  await act(async () => {
    saved.resolve();
    await saving;
  });
  if (closed) {
    expect(calls).toBe(1);
    await act(async () => {
      renderer = create(<Capture />);
    });
  }
  expect(calls).toBe(2);
  expect(current?.value).toBe("accepted");
});
