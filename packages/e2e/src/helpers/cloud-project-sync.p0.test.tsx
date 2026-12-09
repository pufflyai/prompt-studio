import { afterEach, beforeEach, expect, test } from "bun:test";
import type { AccountStatus, ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { CloudContext, type useCloud, useProjectSync } from "cloud/testing";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { cloudQueryFixture } from "./cloud-retained-query.fixture";

type CloudData = NonNullable<ReturnType<typeof useCloud>["data"]>;
type ContextValue = NonNullable<Parameters<typeof CloudContext.Provider>[0]["value"]>;

const previousActEnvironment = Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT");
beforeEach(() => {
  Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", { configurable: true, value: true });
});
afterEach(() => {
  if (previousActEnvironment) Object.defineProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT", previousActEnvironment);
  else Reflect.deleteProperty(globalThis, "IS_REACT_ACT_ENVIRONMENT");
});

const account: AccountStatus = {
  login: { managerOrigin: "https://account.test", relayOrigin: "https://relay.test", accountId: "a", deviceId: "d" },
  features: { relay: true },
  cloudProjects: ["project"],
  cloudProjectsLoaded: true,
};
const synced = { state: "synced", offlineReady: true } as ProjectSyncStatus;
const cloudData = (sync: ProjectSyncStatus): CloudData => ({
  account,
  owningTeamId: undefined,
  owningTeamName: undefined,
  projectRelay: true,
  canManageProject: true,
  canReadTeamProjectAccess: false,
  sync,
  signingIn: false,
  devices: [],
  project: undefined,
});

const mounted = async (stopProjectSync: () => Promise<void>, refresh = async () => {}) => {
  const values: ReturnType<typeof useProjectSync>[] = [];
  let refreshed = 0;
  const client = { account: { stopProjectSync, syncProject: async () => {} } } as unknown as ContextValue["client"];
  const Probe = (props: { data: CloudData }) => {
    values.push(
      useProjectSync("project", props.data, async () => {
        refreshed++;
        await refresh();
      }),
    );
    return null;
  };
  const tree = (data: CloudData) => (
    <CloudContext.Provider value={{ client, t: () => "" }}>
      <Probe data={data} />
    </CloudContext.Provider>
  );
  let root: ReactTestRenderer | undefined;
  await act(async () => {
    root = create(tree(cloudData(synced)));
  });
  return {
    latest: () => values.at(-1)!,
    refreshed: () => refreshed,
    update: (data: CloudData) => act(async () => root!.update(tree(data))),
  };
};

test("making a project local shows it as local before Cloud answers", async () => {
  const stop = Promise.withResolvers<void>();
  const view = await mounted(() => stop.promise);
  let returned: unknown;
  await act(async () => {
    returned = view.latest().makeLocal();
  });
  // The confirmation closes as soon as its action returns, so the request must not be awaited.
  expect(returned).toBeUndefined();
  expect(view.latest().local).toBe(true);
  expect(view.latest().shown.sync.state).toBe("local");
  await act(async () => stop.resolve());
  expect(view.refreshed()).toBe(1);
  // Cloud confirms; the confirmed state now owns the label.
  await view.update(cloudData({ ...synced, state: "local" }));
  expect(view.latest().local).toBe(true);
  await view.update(cloudData(synced));
  expect(view.latest().local).toBe(false);
});

test("a failed request returns to the synced state with its error", async () => {
  const stop = Promise.withResolvers<void>();
  const view = await mounted(() => stop.promise);
  await act(async () => view.latest().makeLocal());
  expect(view.latest().local).toBe(true);
  await act(async () => stop.reject(new Error("Cloud is unreachable")));
  expect(view.latest().local).toBe(false);
  expect(view.latest().shown.sync.state).toBe("synced");
  expect(view.latest().error).toBe("Cloud is unreachable");
  expect(view.refreshed()).toBe(0);
});

test("Sync with Cloud supersedes a Make local that has not answered", async () => {
  const stop = Promise.withResolvers<void>();
  const view = await mounted(() => stop.promise);
  await act(async () => view.latest().makeLocal());
  expect(view.latest().local).toBe(true);
  await act(async () => view.latest().sync());
  // The late failure of the superseded request neither reverts nor reports anything.
  await act(async () => stop.reject(new Error("Cloud is unreachable")));
  expect(view.latest().local).toBe(false);
  expect(view.latest().error).toBeUndefined();
});

test("after Make local settles, the next Cloud status decides even if it is not local", async () => {
  const f = cloudQueryFixture();
  try {
    await f.open();
    const query = f.queries.projectSync;
    const before = query.getSnapshot().data!;
    const stop = Promise.withResolvers<void>();
    const refreshed = Promise.withResolvers<void>();
    const view = await mounted(
      () => stop.promise,
      async () => {
        await query.refresh();
        refreshed.resolve();
      },
    );
    await view.update(cloudData(before));
    await act(async () => view.latest().makeLocal());
    const read = f.holdSync();
    await act(async () => stop.resolve());
    await read.entered;
    expect(view.latest().local).toBe(true);
    await act(async () => {
      read.resolve({ ...before });
      await refreshed.promise;
    });
    expect(query.getSnapshot().data).toBe(before);
    expect(view.latest().shown.sync.state).toBe("synced");
  } finally {
    await f.dispose();
  }
});
