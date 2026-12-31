import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { capture } from "./decisions";
import { allocateId, checkWorkspaceIds } from "./identities";
import { bookFixture } from "./model.fixture";
import { saveRecord } from "./records";

test("allocation skips active and retired rules, local decisions and pending additions", async () => {
  const storage = createMemoryStorage();
  const book = bookFixture();
  book.retired.push("D-094");
  expect(await allocateId(storage, book)).toBe("D-095");
  await saveRecord(storage, "decision", capture("D-101", "w", "One"));
  expect(await allocateId(storage, book)).toBe("D-102");
  await saveRecord(storage, "amendment", { id: "add", operations: [{ type: "ADD", after: { ref: "D-999" } }] });
  expect(await allocateId(storage, book)).toBe("D-1000");
  expect(await allocateId(storage, book)).toBe("D-1001");
  await expect(checkWorkspaceIds(storage, ["D-101"])).rejects.toThrow("workspace decision");
});

test("a workspace with numbered ideas can still allocate a new decision", async () => {
  const storage = createMemoryStorage();
  await saveRecord(storage, "decision", capture("IDEA-200", "w", "One"));
  await saveRecord(storage, "decision", capture("D-150", "w", "Two"));
  await saveRecord(storage, "decision", capture("unnumbered", "w", "Three"));
  expect(await allocateId(storage, bookFixture())).toBe("D-201");
});
