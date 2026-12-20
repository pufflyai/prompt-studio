import { expect, test } from "bun:test";
import { plannerStorage } from "./planner-storage.fixture";
import {
  deleteTicketBlobs,
  deleteTicketScopedBlobs,
  readTicketFileContent,
  storeTicketFileContent,
  updateTicketFileContent,
} from "./ticket-file-content";

test("ticket cleanup keeps shared uploads and another ticket's files", async () => {
  const storage = plannerStorage();
  const upload = { name: "proof.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]) };
  const project = await storage.files.put(upload);
  const dashboard = await storage.files.put(upload, { type: "resource", id: "a" });
  const first = await storeTicketFileContent(storage, "a", "same.md", "first");
  const other = await storeTicketFileContent(storage, "b", "same.md", "other");
  await deleteTicketScopedBlobs(storage, "a", [dashboard.id, project.id, other]);
  expect(await storage.files.get(dashboard.id)).toBeUndefined();
  expect(await storage.files.get(first)).toBeDefined();
  await deleteTicketBlobs(storage, "a");
  expect(await storage.files.get(first)).toBeUndefined();
  expect(await storage.files.getBytes(project.id)).toEqual(upload.data);
  expect(new TextDecoder().decode(await storage.files.getBytes(other))).toBe("other");
});

test("ticket file edits and renames preserve the original source and full Unicode content", async () => {
  const storage = plannerStorage();
  const content = "🙃".repeat(350000);
  const blobId = await storeTicketFileContent(storage, "a", "notes.md", content);
  const file = { id: "logical", name: "notes.md", createdAt: "now", updatedAt: "now", blobId };
  expect(await updateTicketFileContent(storage, file, "new.md")).toBe(blobId);
  expect(await readTicketFileContent(storage, file)).toBe(content);
  expect(await updateTicketFileContent(storage, file, "new.md", `${content}!`)).toBe(blobId);
  expect(await readTicketFileContent(storage, file)).toBe(`${content}!`);
  expect(await storage.files.list({ type: "resource", id: "a" })).toHaveLength(1);
  expect(await storage.files.list()).toEqual([]);
});
