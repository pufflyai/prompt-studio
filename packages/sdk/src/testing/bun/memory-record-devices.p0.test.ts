import { expect, test } from "bun:test";
import { createMemoryRecordDevices } from "./index";

test("two offline extension devices exchange actual ordered saves and keep their own outcomes", async () => {
  const pair = createMemoryRecordDevices({ kinds: { ticket: { text: ["/content"] } } });
  try {
    const [first, second] = pair.devices.map((device) => device.records);
    const original = await first.commit({
      operationId: "seed",
      edits: [{ kind: "ticket", id: "one", replace: { content: "Draft", status: "open", title: "Ticket" } }],
    });
    expect(original.state).toBe("offline");
    expect(await second.get("one")).toBeUndefined();
    await pair.merge();
    expect((await first.outcome("seed"))?.state).toBe("synced");
    expect((await second.get("one"))?.value.content).toBe("Draft");
    await first.commit({ operationId: "change", edits: [{ kind: "ticket", id: "one", set: { "/status": "done" } }] });
    await second.commit({
      operationId: "change",
      edits: [{ kind: "ticket", id: "one", set: { "/title": "Updated" } }],
    });
    expect((await second.get("one"))?.value.status).toBe("open");
    await pair.merge();
    for (const device of [first, second]) {
      expect((await device.get("one"))?.value).toEqual({ content: "Draft", status: "done", title: "Updated" });
      expect((await device.outcome("change"))?.state).toBe("synced");
    }
    await second.commit({ operationId: "remove", edits: [{ kind: "ticket", id: "one", delete: true }] });
    expect(await second.deletion("one")).toBe("pending");
    await pair.merge();
    expect(await first.deletion("one")).toBe("deleted");
    expect(await second.deletion("one")).toBe("deleted");
  } finally {
    await pair.close();
  }
  await expect(pair.merge()).rejects.toThrow("closed");
});

test("two conditional writes to one path settle in order and expose the losing conflict", async () => {
  const pair = createMemoryRecordDevices({ kinds: { ticket: {} } });
  try {
    const [first, second] = pair.devices;
    await first.records.commit({
      operationId: "seed",
      edits: [{ kind: "ticket", id: "one", replace: { status: "open" } }],
    });
    await pair.merge();
    for (const [index, { records }] of pair.devices.entries()) {
      const observed = (await records.get("one"))!.at;
      const input = {
        operationId: "change",
        conditional: true,
        observed,
        edits: [{ kind: "ticket", id: "one", set: { "/status": index ? "later" : "first" } }],
      };
      expect((await records.commit(input)).state).toBe("offline");
      expect((await records.commit(input)).state).toBe("offline");
    }
    await pair.merge();
    expect((await first.records.outcome("change"))?.state).toBe("synced");
    expect(await second.records.outcome("change")).toMatchObject({
      state: "refused",
      conflicts: [{ id: "one", path: "/status" }],
    });
    expect((await second.records.get("one"))?.value).toEqual({ status: "first" });
  } finally {
    await pair.close();
  }
});

test("a local guard catches pending changes before ordering and incoming changes after ordering", async () => {
  const pair = createMemoryRecordDevices({ kinds: { state: {} } });
  try {
    const [a, b] = pair.devices.map((device) => device.records);
    await a.commit({ operationId: "on", edits: [{ id: "owner", kind: "state", replace: { active: true } }] });
    await pair.merge();
    const original = (await a.get("owner"))!;
    const other = (await b.get("owner"))!;
    await a.commit({ operationId: "off", edits: [{ id: "owner", kind: "state", replace: { active: false } }] });
    expect((await a.get("owner"))?.rev).toBe(original.rev);
    const start = (at: string) => ({
      operationId: "start",
      localGuards: [{ id: "owner", at }],
      edits: [{ id: "run", kind: "state", replace: { active: true } }],
    });
    expect((await a.commit(start(original.at))).state).toBe("refused");
    await pair.merge();
    expect((await b.commit(start(other.at))).state).toBe("refused");
    expect(await b.get("run")).toBeUndefined();
  } finally {
    await pair.close();
  }
});
