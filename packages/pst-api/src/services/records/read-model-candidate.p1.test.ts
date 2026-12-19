import { expect, spyOn, test } from "bun:test";
import { rename } from "node:fs/promises";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const sourceDecoding = () => {
  let count = 0;
  const parse = JSON.parse;
  const spy = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
    if (text.includes("candidate-cache-source-probe")) count++;
    return parse(text, reviver);
  });
  return { count: () => count, close: () => spy.mockRestore() };
};

test("the first real candidate prepares without an already admitted catalog", async () => {
  const f = await readModelHostFixture({ admitInitial: false });
  try {
    const candidate = await f.candidate([hostTaskModel]);
    try {
      const prepared = await f.records.prepareDeclaredReadModel(
        f.owner,
        { bundle: "tasks", parameters: { statuses: ["todo", "done"] } },
        candidate.capture,
      );
      expect(prepared.fingerprint).toBeString();
      await prepared.close();
    } finally {
      candidate.cancel();
    }
  } finally {
    await f.close();
  }
});

test("cancelling an unadmitted candidate preserves the old ready cache without reopening source bodies", async () => {
  const f = await readModelHostFixture();
  try {
    await f.seed(f.owner, "one", {
      id: "one",
      status: "todo",
      position: "a",
      body: "candidate-cache-source-probe",
    });
    await (await f.prepare()).close();
    const candidate = await f.candidate([{ ...hostTaskModel, version: 2 }]);
    try {
      const prepared = await f.records.prepareDeclaredReadModel(
        f.owner,
        { bundle: "tasks", parameters: { statuses: ["todo", "done"] } },
        candidate.capture,
      );
      await prepared.close();
    } finally {
      candidate.cancel();
    }
    const decoded = sourceDecoding();
    try {
      const prepared = await f.prepare();
      const models = f.records.forReadModels(f.owner);
      const selected = await models.select({ binding: prepared.binding, plan: "all" });
      expect((await models.project({ selection: selected.selection })).rows).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
  } finally {
    await f.close();
  }
});

test("an unavailable admitted-source capture preserves the prior cache for recovery", async () => {
  const f = await readModelHostFixture();
  try {
    await f.seed(f.owner, "one", {
      id: "one",
      status: "todo",
      position: "a",
      body: "candidate-cache-source-probe",
    });
    await (await f.prepare()).close();
    await f.records.closeProject(f.owner.projectId);
    const path = f.declarationFile();
    await rename(path, `${path}.unavailable`);
    try {
      await expect(f.prepare()).rejects.toThrow("ENOENT");
    } finally {
      await rename(`${path}.unavailable`, path);
    }
    const decoded = sourceDecoding();
    try {
      const prepared = await f.prepare();
      const models = f.records.forReadModels(f.owner);
      expect(
        (
          await models.project({
            selection: (await models.select({ binding: prepared.binding, plan: "all" })).selection,
          })
        ).rows,
      ).toHaveLength(1);
      expect(decoded.count()).toBe(0);
    } finally {
      decoded.close();
    }
    expect((await f.records.forOwner(f.owner).get("one"))?.value.id).toBe("one");
  } finally {
    await f.close();
  }
});
