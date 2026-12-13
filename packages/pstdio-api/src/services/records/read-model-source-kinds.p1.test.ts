import { expect, spyOn, test } from "bun:test";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const mixedLeaf: RecordReadModelBundle = {
  id: "status-definitions",
  version: 1,
  inputs: {},
  models: {
    status: {
      kinds: ["status", "tag"],
      fields: { position: { type: "number", path: ["position"] }, body: { type: "object", path: [] } },
    },
  },
  plans: { all: { model: "status", fields: ["body"], orderBy: [{ field: "position", direction: "asc" }] } },
};
const tasks = (parameterized = false): RecordReadModelBundle => ({
  ...structuredClone(hostTaskModel),
  inputs: {
    ...(parameterized ? { caller: { type: "string" as const, source: "parameter" as const } } : {}),
    statuses: {
      type: "array",
      source: { bundle: "status-definitions", model: "status", plan: "all", field: "body", limit: 1 },
    },
  },
});

test("a mixed-kind status source fails preflight before unrelated tags can be decoded or cause overflow", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  try {
    await f.configure(f.owner, [mixedLeaf, tasks()]);
    await f.records.registerKinds({ ...f.owner, kinds: { status: {}, tag: {} } });
    await f.records.forOwner(f.owner).commit({
      operationId: "definitions",
      edits: [
        { id: "open", kind: "status", replace: { value: "open", position: 0 } },
        { id: "tag", kind: "tag", replace: { value: "tag", position: 1, label: "unrelated-tag-body" } },
      ],
    });
    let unrelated = 0;
    const parse = JSON.parse;
    const decoding = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
      if (text.includes('"unrelated-tag-body"') && !text.includes('"record-model-value-v1"')) unrelated++;
      return parse(text, reviver);
    });
    try {
      await expect(f.records.forReadModels(f.owner).prepare({ bundle: "tasks" })).rejects.toMatchObject({
        code: "model_input_invalid",
      });
      expect(unrelated).toBe(0);
    } finally {
      decoding.mockRestore();
    }
    expect(await f.records.forOwner(f.owner).count({ kind: "status" })).toBe(1);
    expect(await f.records.forOwner(f.owner).count({ kind: "tag" })).toBe(1);
  } finally {
    await f.close();
  }
});

test("parameterized candidates cannot skip mixed-kind source validation before private installation admission", async () => {
  const f = await readModelHostFixture();
  try {
    await f.records.registerKinds({ ...f.owner, kinds: { status: {}, tag: {} } });
    const candidate = await f.candidate([mixedLeaf, tasks(true)]);
    const pending = f.records.beginReadModelInstallation([{ owner: f.owner, capture: candidate.capture }]);
    try {
      await expect(pending).rejects.toMatchObject({ code: "model_input_invalid" });
    } finally {
      await pending.then(
        (installation) => installation.close(),
        () => {},
      );
      candidate.cancel();
    }
  } finally {
    await f.close();
  }
});
