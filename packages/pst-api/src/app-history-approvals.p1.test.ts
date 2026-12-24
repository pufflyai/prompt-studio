import { expect, test } from "bun:test";
import { appHistoryFixture } from "./app-history-publication.fixture";
import { historyItemId } from "./services/core-records/history/identity";

test("pending and resolved approvals republish only the owning device's private session", async () => {
  const f = await appHistoryFixture();
  const request = { id: "confirm", toolName: "shell", toolUseId: "tool", toolInput: { command: "private test" } };
  let pending = [request];
  let changed: ((id: string) => void) | undefined;
  try {
    const owner = await f.scheduler({
      approvals: {
        current: (id) => (id === "s" ? pending : []),
        watch(listener) {
          changed = listener;
          return () => {
            changed = undefined;
          };
        },
      },
    });
    f.state.local.sessions.create({ id: "s", project_id: "p", title: "Approval" });
    await owner.start();
    const id = historyItemId("session", "device-a", "s");
    const read = () => f.state.manager.records.forOwner(f.owner()).get(id);
    expect((await read())?.value.row).toMatchObject({ approval_requests: [request] });
    pending = [];
    changed!("s");
    await owner.drain();
    expect((await read())?.value.row).toMatchObject({ approval_requests: [] });
    pending = [request];
    changed!("missing");
    changed!("s");
    await owner.drain();
    expect((await read())?.value.row).toMatchObject({ approval_requests: [request] });
    expect(f.state.local.history.pending()).toEqual([]);
    expect(f.errors).toEqual([]);
    await owner.close();
    expect(changed).toBeUndefined();
  } finally {
    await f.close();
  }
});
