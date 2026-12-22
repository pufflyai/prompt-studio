import { expect } from "bun:test";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithApp } from "../../../test-utils/test-with-app";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { createSessionsApi } from "./sessions";

testWithApp(
  "public extension sessions allow optional-cwd chat in a cloud project while requiring a folder for coding",
  async (open) => {
    let catalogAvailable = false;
    const handle = await open({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("chat", {
          provider: {
            cwdRequirement: "optional",
            async listModels() {
              if (!catalogAvailable) throw new Error("Model catalog unavailable");
              return [];
            },
          },
        }),
        createTestHarnessRecord("coder", { provider: { cwdRequirement: "required" } }),
      ]),
    });
    try {
      const project = await handle.deps.projectService.create({ name: "Cloud chat" });
      await handle.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" });
      const api = createSessionsApi(handle.deps, { projectId: project.id, project: { ...project, shorthand: "CC" } });
      await expectRejection(
        api.create({ title: "Code", prompt: "Hello", harness: { harnessId: testHarnessId("coder") } }),
      ).toThrow("folder");
      const chatInput = {
        id: crypto.randomUUID(),
        title: "Chat",
        prompt: "Hello",
        harness: { harnessId: testHarnessId("chat") },
      };
      await expectRejection(api.create(chatInput)).toMatchObject({
        name: "SessionCreateRefused",
        message: "Model catalog unavailable",
      });
      expect((await api.query({ limit: 10 })).items).toEqual([]);
      catalogAvailable = true;
      const chat = await api.create(chatInput);
      expect(chat.id).toBe(chatInput.id);
      expect(chat.cwd).toBeNull();
      expect(chat.workspaceId).toBeTruthy();
      await expectRejection(api.create(chatInput)).toMatchObject({ name: "CreationIdConflict" });
    } finally {
      await handle.close();
    }
  },
);
