import { expect } from "bun:test";
import { rm, truncate } from "node:fs/promises";
import type { DeviceCommand } from "pst-api-contracts";
import { DeviceCommandInputError } from "pst-sync/relay";
import { deviceCommandInputLimit } from "pst-sync-contracts";
import { uploadSessionAttachment } from "../../features/sessions/session-attachment-upload";
import { expectRejection } from "../../test-utils/expect-rejection";
import { testWithApp } from "../../test-utils/test-with-app";
import {
  DeviceCommandAttachmentError,
  executeWithDeviceAttachments,
  withDeviceCommandAttachments,
} from "./device-command-attachments";

testWithApp("replays older drafts after MIME normalization but rejects changed bytes", async (open) => {
  const app = await open();
  try {
    const project = await app.deps.projectService.create({ name: "Retry legacy attachments" });
    const fileId = crypto.randomUUID();
    const send = (text: string) =>
      executeWithDeviceAttachments(
        app.deps,
        project.id,
        {
          type: "session.create",
          input: { projectId: project.id, title: "Retry", attachments: [{ fileId }] },
          attachmentContents: [
            {
              fileId,
              name: "notes.ts",
              mimeType: "application/octet-stream",
              data: Buffer.from(text).toString("base64"),
            },
          ],
        },
        async () => ({ status: 201, body: null }),
      );
    expect((await send("first")).status).toBe(201);
    expect((await app.deps.fileService.get(fileId))?.mime_type).toBe("text/plain");
    expect((await send("first")).status).toBe(201);
    expect((await send("changed")).status).toBe(400);
  } finally {
    await app.close();
  }
});

for (const kind of ["attachments", "prompt"] as const) {
  testWithApp(`rejects excessive encoded ${kind} before reading attachment bytes`, async (open) => {
    const app = await open();
    try {
      const project = await app.deps.projectService.create({ name: "Attachment admission" });
      const attachments = [];
      const paths = new Set<string>();
      for (let index = 0; index < (kind === "attachments" ? 2 : 1); index++) {
        const file = await uploadSessionAttachment(app.deps, project.id, {
          name: `context-${index}.txt`,
          data: Buffer.alloc(kind === "attachments" ? 25 * 1024 * 1024 : 1),
          mimeType: "text/plain",
        });
        attachments.push({ fileId: file.fileId });
        paths.add((await app.deps.fileService.get(file.fileId))!.storage_path);
      }
      // Unreadable blobs make any premature read fail with ENOENT instead of the input-size error.
      for (const path of paths) await rm(path);
      let sent = false;
      const command: DeviceCommand = {
        type: "session.create",
        input: {
          projectId: project.id,
          title: "Large action",
          prompt: kind === "prompt" ? "x".repeat(deviceCommandInputLimit) : "Start",
          attachments,
        },
      };
      await expectRejection(
        withDeviceCommandAttachments(app.deps, project.id, command, async () => {
          sent = true;
          return null;
        }),
      ).toBeInstanceOf(DeviceCommandInputError);
      expect(sent).toBe(false);
    } finally {
      await app.close();
    }
  });
}
testWithApp(
  "admitted attachments keep exact bytes and metadata while duplicate references travel once",
  async (open) => {
    const app = await open();
    try {
      const project = await app.deps.projectService.create({ name: "Admitted attachment" });
      const bytes = Buffer.from([0, 1, 2, 255]);
      const file = await uploadSessionAttachment(app.deps, project.id, {
        name: 'notes-å".txt',
        data: bytes,
        mimeType: "text/plain",
      });
      const command: DeviceCommand = {
        type: "session.create",
        input: {
          projectId: project.id,
          title: "Small action",
          attachments: [{ fileId: file.fileId }, { fileId: file.fileId }],
        },
      };
      await withDeviceCommandAttachments(app.deps, project.id, command, async (sent) => {
        expect(sent).toMatchObject({
          attachmentContents: [
            { fileId: file.fileId, name: file.name, mimeType: "text/plain", data: bytes.toString("base64") },
          ],
        });
        if (sent.type !== "session.create") throw new Error("Wrong command");
        expect(sent.attachmentContents).toHaveLength(1);
        expect(Buffer.byteLength(JSON.stringify(sent))).toBeLessThanOrEqual(deviceCommandInputLimit);
        return null;
      });
    } finally {
      await app.close();
    }
  },
);

for (const change of ["growth", "missing"] as const) {
  testWithApp(`bounds attachment reads when the stored blob changes through ${change}`, async (open) => {
    const app = await open();
    try {
      const project = await app.deps.projectService.create({ name: "Changed attachment" });
      const file = await uploadSessionAttachment(app.deps, project.id, {
        name: "context.txt",
        data: Buffer.from([0]),
        mimeType: "text/plain",
      });
      const path = (await app.deps.fileService.get(file.fileId))!.storage_path;
      if (change === "growth") await truncate(path, deviceCommandInputLimit);
      else await rm(path);
      let sent = false;
      await expectRejection(
        withDeviceCommandAttachments(
          app.deps,
          project.id,
          {
            type: "session.create",
            input: { projectId: project.id, title: "Changed blob", attachments: [{ fileId: file.fileId }] },
          },
          async () => {
            sent = true;
            return null;
          },
        ),
      ).toBeInstanceOf(change === "growth" ? DeviceCommandInputError : DeviceCommandAttachmentError);
      expect(sent).toBe(false);
    } finally {
      await app.close();
    }
  });
}
