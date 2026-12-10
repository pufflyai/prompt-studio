import { expect, test } from "bun:test";
import type { WebviewHostProps } from "pstdio-api-contracts/extension-kernel";
import { createPaintQueryState } from "./paint-query-state";

const props = (accountId = "one") =>
  ({
    projectId: "project",
    queryScope: { runtimeId: "runtime", accountId },
    serviceQueries: { account: { owner: "account", values: [] } },
  }) as unknown as WebviewHostProps;
test("service-query loading DOM is never declared fresh during a new authority", () => {
  const state = createPaintQueryState();
  expect(state.reset("first", props(), true)).toEqual({ useful: false, fresh: false });
  const request = state.begin("account.read", { op: "query", query: { operation: "observe", requestId: "read" } });
  expect(state.current(request)).toBe(true);
  expect(state.reset("second", props("two"), false)).toEqual({ useful: false, fresh: false });
  expect(state.current(request)).toBe(false);
  expect(state.event("account.query", { requestId: "read", snapshot: { data: "old" } })).toBeUndefined();
});
test("valid memberships continue refreshing snapshots after a locale or theme generation changes", () => {
  const state = createPaintQueryState();
  state.reset("first", props(), true);
  const request = state.begin("account.read", { op: "query", query: { operation: "observe", requestId: "read" } });
  state.reset("visual-change", props(), false);
  expect(state.current(request)).toBe(true);
  expect(state.event("account.query", { requestId: "read", snapshot: { data: "new" } })).toEqual({ data: "new" });
});
