import { expect, test } from "bun:test";
import { createMemoryRepoFiles } from "@pstdio/sdk/testing";
import { ticketFilesDir } from "../data/draft-storage";
import { plannerStorage } from "../data/planner-storage.fixture";
import { seedDefaultStatuses, seedDefaultTags } from "../data/seed";
import { ticketsCollection } from "../data/ticket-context.fixture";
import { ticketFileGroup } from "../data/ticket-file-content";
import { readTicketImageCheckout } from "../data/ticket-image-checkout";
import { attachTicketFileCommand } from "./attach-ticket-file";
import { makeCommandArgs } from "./command-context.fixture";
import { detachTicketFileCliCommand } from "./detach-ticket-file";
import { listTicketFilesCommand } from "./list-ticket-files";
import { pullTicketCommand } from "./pull-ticket";
import { saveTicketCommand } from "./save-ticket";
import { writeTicketCommand } from "./write-ticket";

const ticketWithTwoImages = async () => {
  const storage = plannerStorage();
  await seedDefaultStatuses(storage);
  await seedDefaultTags(storage);
  const projectFiles = createMemoryRepoFiles();
  const args = <P extends Record<string, unknown>>(params: P) =>
    makeCommandArgs({ storage, params, overrides: { projectFiles } });
  const { shorthand } = await writeTicketCommand.run(...args({ title: "Screenshots" }));
  const files = ticketFilesDir(shorthand);
  await projectFiles.writeBytes(`${files}/before.png`, new Uint8Array([1]));
  await projectFiles.writeBytes(`${files}/after.png`, new Uint8Array([2]));
  await saveTicketCommand.run(...args({ id: shorthand }));
  const ticket = () =>
    ticketsCollection(storage)
      .list()
      .then(([stored]) => stored!);
  return { storage, projectFiles, args, shorthand, files, ticket };
};

test("detaching one attachment by its listed name keeps the other and survives the next save", async () => {
  const { projectFiles, args, shorthand, files, ticket } = await ticketWithTwoImages();
  expect((await ticket()).attachments?.map(({ name }) => name).sort()).toEqual(["after.png", "before.png"]);

  const result = await detachTicketFileCliCommand.run(...args({ id: shorthand, file: "before.png" }));

  expect(result).toMatchObject({ shorthand, removed: { name: "before.png" } });
  expect((await ticket()).attachments?.map(({ name }) => name)).toEqual(["after.png"]);
  expect(await projectFiles.exists(`${files}/before.png`)).toBe(false);
  expect(Object.keys(await readTicketImageCheckout(projectFiles, shorthand))).toEqual(["after.png"]);

  await saveTicketCommand.run(...args({ id: shorthand }));

  expect((await ticket()).attachments?.map(({ name }) => name)).toEqual(["after.png"]);
  expect(await listTicketFilesCommand.run(...args({ id: shorthand }))).toMatchObject([
    { file: "after.png", storage: "yes", local: "yes" },
  ]);
});

test("detaching an attachment that was never pulled keeps an unsaved local file with the same name", async () => {
  const { storage, projectFiles, args, shorthand, files, ticket } = await ticketWithTwoImages();
  const upload = {
    id: "upload-1",
    name: "upload.png",
    mimeType: "image/png",
    size: 1,
    hash: "hash",
    url: "/upload-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  await attachTicketFileCommand.run(
    ...makeCommandArgs({ storage, params: { ticketId: (await ticket()).id, ref: upload } }),
  );
  await projectFiles.writeBytes(`${files}/upload.png`, new Uint8Array([9]));

  await detachTicketFileCliCommand.run(...args({ id: shorthand, file: upload.id }));

  expect((await ticket()).attachments?.map(({ id }) => id)).not.toContain(upload.id);
  expect(await projectFiles.exists(`${files}/upload.png`)).toBe(true);
  expect(Object.keys(await readTicketImageCheckout(projectFiles, shorthand)).sort()).toEqual([
    "after.png",
    "before.png",
  ]);
});

test("an unknown attachment name changes nothing and points to list-ticket-files", async () => {
  const { args, shorthand, ticket } = await ticketWithTwoImages();

  await expect(detachTicketFileCliCommand.run(...args({ id: shorthand, file: "missing.png" }))).rejects.toThrow(
    "Run list-ticket-files",
  );
  expect((await ticket()).attachments).toHaveLength(2);
});

test("repeating a detach by name does not remove a second attachment with the same stored name", async () => {
  const { storage, args, shorthand, ticket } = await ticketWithTwoImages();
  const { id: ticketId } = await ticket();
  const files = storage.files;
  const uploads = [];
  for (const byte of [7, 8]) {
    const blob = await files.put(
      { name: "shot.png", data: new Uint8Array([byte]), mimeType: "image/png" },
      ticketFileGroup(ticketId),
    );
    const ref = { ...blob, hash: blob.hash ?? String(byte) };
    await attachTicketFileCommand.run(...makeCommandArgs({ storage, params: { ticketId, ref } }));
    uploads.push(ref.id);
  }
  await pullTicketCommand.run(...args({ id: shorthand, force: true }));
  expect(await listTicketFilesCommand.run(...args({ id: shorthand }))).toEqual(
    expect.arrayContaining([expect.objectContaining({ file: "shot (2).png", storage: "yes", local: "yes" })]),
  );

  await detachTicketFileCliCommand.run(...args({ id: shorthand, file: "shot.png" }));
  await expect(detachTicketFileCliCommand.run(...args({ id: shorthand, file: "shot.png" }))).rejects.toThrow(
    "Run list-ticket-files",
  );

  expect((await ticket()).attachments?.filter(({ name }) => name === "shot.png").map(({ id }) => id)).toEqual([
    uploads[1],
  ]);
});
