import { describe, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessResumeInput, HarnessStartInput, SessionMessage } from "pst-api-contracts";
import { testWithApp } from "../../../test-utils/test-with-app";
import {
  createIsolatedApp,
  createProject,
  FAKE_ID,
  uploadAttachment,
  waitForCompleted,
} from "./session-attachments.test-utils";

describe("session attachment uploads", () => {
  testWithApp("passes a text patch with an unrecognized file type to the harness", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Attached Session Project");
      const content = "--- a/title\n+++ b/title\n@@ -1 +1 @@\n-Cafe\n+Café\n";
      const attachment = await uploadAttachment(isolated.app, project.id, {
        name: "title.patch",
        content,
        type: "application/octet-stream",
      });

      const createRes = await isolated.app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          project_id: project.id,
          title: "Attached start",
          prompt: "Use the attachment",
          agent: FAKE_ID,
          attachments: [{ file_id: attachment.file_id }],
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { id: string };
      await waitForCompleted(isolated, created.id);

      const startInput = isolated.harness.start.mock.calls[0]?.[1] as HarnessStartInput;
      expect(startInput.attachments).toHaveLength(1);
      expect(startInput.attachments?.[0]).toMatchObject({
        fileId: attachment.file_id,
        fileName: "title.patch",
        mimeType: "text/plain",
        sizeBytes: Buffer.byteLength(content),
      });
      expect(readFileSync(startInput.attachments![0]!.localPath, "utf8")).toBe(content);

      const conversationRes = await isolated.app.request(`/v1/sessions/${created.id}/conversation`);
      expect(conversationRes.status).toBe(200);
      const conversation = (await conversationRes.json()) as { messages: SessionMessage[] };
      expect(conversation.messages[0]?.parts).toContainEqual(
        expect.objectContaining({ type: "file", fileId: attachment.file_id, filename: "title.patch" }),
      );
    } finally {
      await isolated.close();
    }
  });

  testWithApp("accepts supported attachment types and rejects unsupported uploads", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Supported Attachment Upload Project");
      const codeAttachment = await uploadAttachment(isolated.app, project.id, {
        name: "session-context.ts",
        content: "export const value = 1;",
        type: "application/octet-stream",
      });

      expect(codeAttachment.name).toBe("session-context.ts");
      expect(codeAttachment.mime_type).toBe("text/plain");
      const workbookAttachment = await uploadAttachment(isolated.app, project.id, {
        name: "planning.xlsx",
        content: "accepted workbook",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      expect(workbookAttachment.name).toBe("planning.xlsx");

      for (const name of ["photo.JPG", "photo.jpeg", "photo.jfif", "photo"]) {
        const image = await uploadAttachment(isolated.app, project.id, {
          name,
          content: "jpeg attachment",
          type: name === "photo" ? "image/jpeg" : "application/octet-stream",
        });
        expect(image).toMatchObject({ name, mime_type: "image/jpeg" });
      }

      const webp = await uploadAttachment(isolated.app, project.id, {
        name: "photo.webp",
        content: "image attachment",
        type: "application/octet-stream",
      });
      expect(webp.mime_type).toBe("image/webp");

      for (const name of ["Makefile", "example.custom"]) {
        const text = await uploadAttachment(isolated.app, project.id, {
          name,
          content: "build:\n\techo hello\n",
          type: "application/octet-stream",
        });
        expect(text).toMatchObject({ name, mime_type: "text/plain" });
      }

      const binary = await isolated.app.request(`/v1/projects/${project.id}/session-attachments`, {
        method: "POST",
        headers: { "content-type": "text/plain", "x-file-name": "invalid.patch" },
        body: new Uint8Array([0xff, 0xfe, 0xff]),
      });
      expect(binary.status).toBe(415);

      const archiveRes = await isolated.app.request(`/v1/projects/${project.id}/session-attachments`, {
        method: "POST",
        headers: {
          "content-type": "application/zip",
          "x-file-name": encodeURIComponent("archive.zip"),
        },
        body: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
      });

      expect(archiveRes.status).toBe(415);
      expect(await archiveRes.json()).toMatchObject({ error: expect.any(String) });
    } finally {
      await isolated.close();
    }
  });

  testWithApp(
    "preserves original bytes and declared encodings for recognized and custom text formats",
    async (open) => {
      const isolated = await createIsolatedApp(open);
      try {
        const project = await createProject(isolated.app, "Unicode attachments");
        const path = `/v1/projects/${project.id}/session-attachments`;
        const patch = Buffer.from("\uFEFF+Résumé\n", "utf16le");
        const latin = Buffer.from("+Café\n", "latin1");
        for (const [name, body, type, expected] of [
          ["unicode.patch", patch, "application/octet-stream", "text/plain"],
          ["unicode.patch", Buffer.from(patch).swap16(), "application/octet-stream", "text/plain"],
          ["unicode.patch", patch.subarray(2), "text/plain; charset=utf-16le", "text/plain; charset=utf-16le"],
          ["title.patch", latin, "text/plain; charset=windows-1252", "text/plain; charset=windows-1252"],
          ["notes.txt", latin, "text/plain; charset=windows-1252", "text/plain; charset=windows-1252"],
          ["notes.md", patch.subarray(2), "text/plain; charset=UTF-16LE", "text/markdown; charset=utf-16le"],
          ["table.csv", Buffer.from("item"), "text/csv; charset=windows-1252", "text/csv; charset=windows-1252"],
          ["code.ts", Buffer.from("hello"), "text/plain; charset=bogus", "text/plain"],
          ["title.patch", latin, "application/octet-stream", "text/plain"],
          ["title.patch", patch.subarray(2), "application/octet-stream", "text/plain; charset=utf-16le"],
          [
            "title.diff",
            Buffer.from(patch.subarray(2)).swap16(),
            "application/octet-stream",
            "text/plain; charset=utf-16be",
          ],
        ] as const) {
          const uploaded = await isolated.app.request(path, {
            method: "POST",
            headers: { "x-file-name": name, "content-type": type },
            body,
          });
          expect(uploaded.status).toBe(201);
          const attachment = (await uploaded.json()) as { file_id: string; mime_type: string };
          expect(attachment.mime_type).toBe(expected);
          const response = await isolated.app.request(`${path}/${attachment.file_id}/content`);
          expect(response.headers.get("content-type")).toBe(expected);
          expect(Buffer.from(await response.arrayBuffer())).toEqual(body);
        }
      } finally {
        await isolated.close();
      }
    },
  );

  testWithApp("serves uploaded markup as a download and limits text attachment size", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Attachment downloads");
      const path = `/v1/projects/${project.id}/session-attachments`;
      const html = "<h1>Report</h1>";
      const file = await uploadAttachment(isolated.app, project.id, {
        name: "report.html",
        content: html,
        type: "text/html",
      });
      const response = await isolated.app.request(`${path}/${file.file_id}/content`);
      expect(response.headers.get("content-disposition")).toContain("attachment");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(await response.text()).toBe(html);

      const oversized = await isolated.app.request(path, {
        method: "POST",
        headers: { "x-file-name": "large.patch", "content-type": "application/octet-stream" },
        body: new Uint8Array(25 * 1024 * 1024 + 1).fill(65),
      });
      expect(oversized.status).toBe(413);
    } finally {
      await isolated.close();
    }
  });
});

describe("session attachment references", () => {
  testWithApp("keeps persisted file parts when the provider transcript has only text", async (open) => {
    const isolated = await createIsolatedApp(open, { transcriptDropsAttachments: true });
    try {
      const project = await createProject(isolated.app, "Transcript Attachment Project");
      const attachment = await uploadAttachment(isolated.app, project.id, {
        name: "transcript-notes.txt",
        content: "refresh context",
        type: "text/plain",
      });

      const createRes = await isolated.app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          project_id: project.id,
          title: "Transcript refresh",
          prompt: "Use the durable attachment",
          agent: FAKE_ID,
          attachments: [{ file_id: attachment.file_id }],
        }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { id: string };
      await waitForCompleted(isolated, created.id);

      const conversationRes = await isolated.app.request(`/v1/sessions/${created.id}/conversation`);
      expect(conversationRes.status).toBe(200);
      const conversation = (await conversationRes.json()) as { messages: SessionMessage[] };
      expect(conversation.messages[0]?.parts).toContainEqual({
        type: "text",
        text: "Use the durable attachment",
      });
      expect(conversation.messages[0]?.parts).toContainEqual(
        expect.objectContaining({ type: "file", fileId: attachment.file_id, filename: "transcript-notes.txt" }),
      );
      expect(conversation.messages[0]?.parts).not.toContainEqual(
        expect.objectContaining({ type: "text", text: expect.stringContaining("<session-attachments>") }),
      );
    } finally {
      await isolated.close();
    }
  });

  testWithApp("rejects attachment refs outside the current project", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const firstProject = await createProject(isolated.app, "Attachment Owner");
      const secondProject = await createProject(isolated.app, "Attachment Consumer");
      const attachment = await uploadAttachment(isolated.app, firstProject.id, {
        name: "private.txt",
        content: "do not cross project boundaries",
        type: "text/plain",
      });

      const createRes = await isolated.app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          project_id: secondProject.id,
          title: "Invalid attachment",
          prompt: "Try attachment",
          agent: FAKE_ID,
          attachments: [{ file_id: attachment.file_id }],
        }),
      });

      expect(createRes.status).toBe(400);
      expect(await createRes.json()).toEqual({ error: `Session attachment not found: ${attachment.file_id}` });
      expect(isolated.harness.start).not.toHaveBeenCalled();
    } finally {
      await isolated.close();
    }
  });

  testWithApp("rejects project files that were not uploaded as session attachments", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Attachment Kind Project");
      const file = await isolated.deps.fileService.upload({
        project_id: project.id,
        file_name: "other-kind.txt",
        file_kind: "extension",
        data: Buffer.from("not a session attachment"),
        mime_type: "text/plain",
      });

      const createRes = await isolated.app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          project_id: project.id,
          title: "Wrong attachment kind",
          prompt: "Try attachment",
          agent: FAKE_ID,
          attachments: [{ file_id: file.id }],
        }),
      });

      expect(createRes.status).toBe(400);
      expect(await createRes.json()).toEqual({ error: `Session attachment not found: ${file.id}` });
      expect(isolated.harness.start).not.toHaveBeenCalled();
    } finally {
      await isolated.close();
    }
  });
});

describe("queued session attachments", () => {
  testWithApp("preserves queued follow-up attachments until dispatch", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Queued Attachment Project");
      const active = await isolated.deps.sessionService.create({
        project_id: project.id,
        title: "Active session",
        agent: FAKE_ID,
        cwd: join(tmpdir(), "queued-session-attachments"),
      });
      await isolated.deps.sessionService.update(active.id, { agent_session_id: "agent-active" });

      const attachment = await uploadAttachment(isolated.app, project.id, {
        name: "queued.txt",
        content: "queued context",
        type: "text/plain",
      });

      const followUpRes = await isolated.app.request(`/v1/sessions/${active.id}/follow-up`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: "Continue with attachment",
          attachments: [{ file_id: attachment.file_id }],
        }),
      });
      expect(followUpRes.status).toBe(200);

      const [queued] = await isolated.deps.sessionQueueEntriesService.listPendingBySession(active.id);
      expect(queued?.attachments_json).toEqual([{ file_id: attachment.file_id }]);

      await isolated.deps.sessionService.transitionStatus(active.id, "completed");
      for (let attempt = 0; attempt < 20 && isolated.harness.resume.mock.calls.length === 0; attempt += 1) {
        await Bun.sleep(20);
      }

      const resumeInput = isolated.harness.resume.mock.calls[0]?.[1] as HarnessResumeInput;
      expect(resumeInput.attachments?.[0]).toMatchObject({
        fileId: attachment.file_id,
        fileName: "queued.txt",
      });
      expect(await isolated.deps.sessionQueueEntriesService.listPendingBySession(active.id)).toEqual([]);
    } finally {
      await isolated.close();
    }
  });

  testWithApp("shows pending active follow-up attachments after conversation refresh", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Active Pending Attachment Project");
      const active = await isolated.deps.sessionService.create({
        project_id: project.id,
        title: "Active pending session",
        agent: FAKE_ID,
        cwd: join(tmpdir(), "active-pending-session-attachments"),
      });
      await isolated.deps.sessionService.update(active.id, { agent_session_id: "agent-active" });

      const attachment = await uploadAttachment(isolated.app, project.id, {
        name: "active-pending.txt",
        content: "active pending context",
        type: "text/plain",
      });

      const followUpRes = await isolated.app.request(`/v1/sessions/${active.id}/follow-up`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prompt: "Queue while active",
          attachments: [{ file_id: attachment.file_id }],
        }),
      });
      expect(followUpRes.status).toBe(200);

      const conversationRes = await isolated.app.request(`/v1/sessions/${active.id}/conversation`);
      expect(conversationRes.status).toBe(200);
      const conversation = (await conversationRes.json()) as { messages: SessionMessage[] };
      expect(conversation.messages.at(-1)?.parts).toContainEqual({ type: "text", text: "Queue while active" });
      expect(conversation.messages.at(-1)?.parts).toContainEqual(
        expect.objectContaining({ type: "file", fileId: attachment.file_id, filename: "active-pending.txt" }),
      );
    } finally {
      await isolated.close();
    }
  });

  testWithApp("deletes unsubmitted draft attachments", async (open) => {
    const isolated = await createIsolatedApp(open);
    try {
      const project = await createProject(isolated.app, "Draft Delete Attachment Project");
      const attachment = await uploadAttachment(isolated.app, project.id, {
        name: "draft.txt",
        content: "draft only",
        type: "text/plain",
      });
      const uploadedFile = await isolated.deps.fileService.get(attachment.file_id);
      expect(uploadedFile).not.toBeNull();
      expect(existsSync(uploadedFile!.storage_path)).toBe(true);

      const deleteRes = await isolated.app.request(
        `/v1/projects/${project.id}/session-attachments/${attachment.file_id}`,
        {
          method: "DELETE",
        },
      );
      expect(deleteRes.status).toBe(204);
      expect(await isolated.deps.fileService.get(attachment.file_id)).toBeNull();
      expect(existsSync(uploadedFile!.storage_path)).toBe(false);

      const contentRes = await isolated.app.request(
        `/v1/projects/${project.id}/session-attachments/${attachment.file_id}/content`,
      );
      expect(contentRes.status).toBe(404);
    } finally {
      await isolated.close();
    }
  });
});
