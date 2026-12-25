import { expect } from "bun:test";
import { seedRecordSkills, writeRecordSkillSource } from "../features/skills/endpoints/skill-source.fixture";
import { expectRejection } from "../test-utils/expect-rejection";
import { testProjectHome } from "../test-utils/test-project-home";

testProjectHome("domain mutations publish project, file, and skill changes once", async ({ open, root }) => {
  const app = await open();
  const { eventBus, projectService, fileService, skillService } = app.deps;
  const events = () => eventBus.getSince(0);
  try {
    await app.startupSettled;
    const project = await projectService.create({ name: "Mutation events" });
    expect(events().filter((event) => event.table === "projects")).toEqual([
      expect.objectContaining({ op: "set", data: project }),
    ]);
    const updated = await projectService.update(project.id, { name: "Updated" });
    expect(
      events()
        .filter((event) => event.table === "projects")
        .at(-1)?.data,
    ).toEqual(updated);
    const file = await fileService.upload({
      project_id: project.id,
      file_name: "context.txt",
      file_kind: "session",
      data: Buffer.from("context"),
    });
    await fileService.update(file.id, { data: Buffer.from("updated") });
    await fileService.remove(file.id);
    expect(
      events()
        .filter((event) => event.table === "files")
        .map((event) => event.op),
    ).toEqual(["set", "set", "delete"]);
    if (skillService.storage === "records") {
      const source = await writeRecordSkillSource(root, app);
      await seedRecordSkills(app, source, project.id, ["example"]);
      const updatedSkill = await skillService.setPreference(project.id, "example", { description: "Updated" });
      expect(updatedSkill?.description).toBe("Updated");
      expect(events().filter((event) => event.table === "skills")).toEqual([
        expect.objectContaining({ op: "set", data: updatedSkill }),
      ]);
    } else {
      const skill = await skillService.create({
        project_id: project.id,
        name: "example",
        description: "Example",
        files: [],
      });
      await skillService.setPreference(project.id, skill.name, { description: "Updated" });
      await skillService.remove(project.id, skill.name);
      expect(events().filter((event) => event.table === "skills")).toHaveLength(3);
    }
    const count = events().length;
    expect(await fileService.remove(file.id)).toBe(false);
    expect(await projectService.update("missing", { name: "Missing" })).toBeNull();
    expect(events()).toHaveLength(count);
  } finally {
    await app.close();
  }
});

testProjectHome("failed initialization leaves no project or file mutation event", async ({ open }) => {
  const app = await open();
  try {
    await app.startupSettled;
    const { projectService, fileService, eventBus } = app.deps;
    await expectRejection(
      projectService.create({ name: "Failed" }, async () => {
        throw new Error("initialize");
      }),
    ).toThrow("initialize");
    expect(eventBus.getSince(0).filter((event) => event.table === "projects")).toEqual([]);
    const project = await projectService.create({ name: "Files" });
    let fileId = "";
    await expectRejection(
      fileService.upload(
        { project_id: project.id, file_name: "file.txt", file_kind: "extension", data: Buffer.from("file") },
        async (file) => {
          fileId = file.id;
          throw new Error("ownership");
        },
      ),
    ).toThrow("ownership");
    expect(await fileService.get(fileId)).toBeNull();
    expect(eventBus.getSince(0).filter((event) => event.table === "files")).toEqual([]);
  } finally {
    await app.close();
  }
});

testProjectHome(
  "failed initialization withdraws a published workspace without inventing a project event",
  async ({ open }) => {
    const app = await open();
    let workspaceId = "";
    try {
      await app.startupSettled;
      await expectRejection(
        app.deps.projectService.create({ name: "Failed workspace setup" }, async (project) => {
          workspaceId = (
            await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Project folder" })
          ).id;
          throw new Error("Workspace initialization failed");
        }),
      ).toThrow("Workspace initialization failed");
      const events = app.deps.eventBus.getSince(0);
      expect(events.filter((event) => event.table === "projects")).toEqual([]);
      expect(
        events
          .filter((event) => event.table === "workspaces" && (event.data as { id: string }).id === workspaceId)
          .map((event) => event.op),
      ).toEqual(["set", "delete"]);
    } finally {
      await app.close();
    }
  },
);
