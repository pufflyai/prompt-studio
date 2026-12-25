import { expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { createFilesStorageService } from "pst-storage";
import { EventBus } from "./features/sync/event-bus";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";

const open = (home: string) => {
  const connection = openSqliteDatabase({ home, experimental: true });
  const state = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot: join(home, "storage"),
    deviceId: "device",
    eventBus: new EventBus(),
    identity: () => undefined,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  return {
    ...state,
    projects: state.app.projectsDBService,
    async shutdown() {
      await state.close();
      connection.close();
    },
  };
};

test("a project owns its Records file from creation until removal, including reuse of its ID", async () => {
  const home = mkdtempSync(join(tmpdir(), "project-lifetime-"));
  const state = open(home);
  const directory = join(home, "records", "p");
  const input = { id: "p", name: "Project" };
  try {
    await state.projects.create(input);
    expect(existsSync(join(directory, "project.db"))).toBe(true);
    const files = createFilesStorageService(join(home, "storage"));
    const bytes = files.writeFile("p", "f", Buffer.from("original"));
    const other = files.writeFile("q", "f", Buffer.from("other"));
    const owner = { projectId: "p", ownerId: "example.notes" };
    await state.manager.records.registerKinds({ ...owner, kinds: { note: {} } });
    const address = { owner, itemId: "file", root: home, path: "docs/one", textPath: "/node" };
    await state.recordProjections.recordInstalled(address, {
      generation: "first",
      revision: "1",
      state: null,
      contentSha256: null,
    });
    expect(await state.recordProjections.read(address)).toBeDefined();
    const notes = state.manager.records.forOwner(owner);
    await notes.commit({ operationId: "one", edits: [{ id: "first", kind: "note", replace: { text: "old" } }] });
    expect(await state.projects.hardDelete("p")).toEqual({ extensionInstances: [] });
    expect(existsSync(directory)).toBe(false);
    expect(existsSync(bytes)).toBe(false);
    expect(await state.recordProjections.read(address)).toBeUndefined();
    expect(await Bun.file(other).text()).toBe("other");
    expect(await state.projects.hardDelete("p")).toBeNull();
    await state.projects.create(input);
    await state.manager.records.registerKinds({ ...owner, kinds: { note: {} } });
    expect(await state.manager.records.forOwner(owner).get("first")).toBeUndefined();
    const orphan = join(home, "records", "orphan");
    mkdirSync(orphan);
    writeFileSync(join(orphan, "unowned"), "keep");
    await expect(state.projects.create({ id: "orphan", name: "new" })).rejects.toThrow();
    expect(await state.projects.get("orphan")).toBeNull();
    expect(await Bun.file(join(orphan, "unowned")).text()).toBe("keep");
  } finally {
    await state.shutdown();
    rmSync(home, { recursive: true, force: true });
  }
});

const interrupt = async (home: string, action: "create" | "delete") => {
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `
    import {createSqliteProjectsAppService,openSqliteDatabase} from "pst-db/sqlite";
    const {db}=openSqliteDatabase({home:${JSON.stringify(home)},experimental:true});
    const interrupt=async()=>{
      console.log("committed");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);
    };
    const projects=createSqliteProjectsAppService(db,{checkNew:()=>{},projectCreated:interrupt,projectDeleted:interrupt});
    await ${action === "create" ? 'projects.create({id:"p",name:"Project"})' : 'projects.hardDelete("p")'};
  `,
    ],
    { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
  );
  try {
    const reader = child.stdout.getReader();
    const line = await reader.read();
    reader.releaseLock();
    expect(new TextDecoder().decode(line.value)).toContain("committed");
  } finally {
    child.kill("SIGKILL");
    await child.exited;
  }
};

test("startup finishes interrupted project creation and deletion exactly once", async () => {
  const home = mkdtempSync(join(tmpdir(), "project-repair-"));
  const file = join(home, "records", "p", "project.db");
  try {
    await interrupt(home, "create");
    expect(existsSync(file)).toBe(false);
    const first = open(home);
    try {
      await first.app.recover();
      await first.app.recover();
      expect((await first.projects.get("p"))?.name).toBe("Project");
      expect(existsSync(file)).toBe(true);
    } finally {
      await first.shutdown();
    }
    await interrupt(home, "delete");
    expect(existsSync(file)).toBe(true);
    const second = open(home);
    try {
      expect(await second.projects.get("p")).toBeNull();
      await second.app.recover();
      expect(existsSync(file)).toBe(false);
      await second.projects.create({ id: "p", name: "New" });
      await second.app.recover();
      expect((await second.projects.get("p"))?.name).toBe("New");
      expect(existsSync(file)).toBe(true);
    } finally {
      await second.shutdown();
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("failed cleanup leaves the identity reserved and retries only inside the owned storage", async () => {
  const home = mkdtempSync(join(tmpdir(), "project-failure-"));
  const state = open(home);
  const files = createFilesStorageService(join(home, "storage"));
  const root = join(home, "storage", "files");
  const saved = join(home, "outside");
  const input = { id: "p", name: "retry" };
  try {
    await state.projects.create(input);
    const file = files.writeFile("p", "f", Buffer.from("keep"));
    renameSync(root, saved);
    symlinkSync(saved, root, "junction");
    await expect(state.projects.hardDelete("p")).rejects.toThrow();
    expect(await Bun.file(file).text()).toBe("keep");
    expect(await state.projects.get("p")).toBeNull();
    await expect(state.projects.create(input)).rejects.toThrow();
    unlinkSync(root);
    renameSync(saved, root);
    await state.app.recover();
    expect(existsSync(file)).toBe(false);
    await state.projects.create(input);
    expect(await state.projects.get("p")).toMatchObject(input);
  } finally {
    await state.shutdown();
    rmSync(home, { recursive: true, force: true });
  }
});
