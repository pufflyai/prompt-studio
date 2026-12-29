import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectPrivateData } from "./project-private-data";

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "project-private-"));
  const input = {
    accountFile: join(root, "native-account.json"),
    deviceId: async () => "device",
    isLocal: async () => true,
  };
  const privateRoot = join(
    `${input.accountFile}.private-projects`,
    createHash("sha256").update("device").digest("hex"),
  );
  return {
    root,
    privateRoot,
    input,
    data: createProjectPrivateData(input),
    close: () => rm(root, { recursive: true, force: true }),
  };
};

test("private save and conversion share one boundary across service owners", async () => {
  const f = await fixture();
  try {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const saving = createProjectPrivateData({
      ...f.input,
      isLocal: async () => {
        entered.resolve();
        await release.promise;
        return true;
      },
    });
    const save = saving.storage("project", "example.private").write("owner", "synthetic private text");
    await entered.promise;
    const converting = f.data.seal("project").then(
      () => "allowed",
      () => "blocked",
    );
    release.resolve();
    await save;
    expect(await converting).toBe("blocked");
    expect(await f.data.storage("project", "example.private").read("owner")).toBe("synthetic private text");
    await expect(f.data.delete("project", false)).rejects.toThrow("owner dashboard");
    expect(await f.data.export("project", true)).toEqual([
      { extensionId: "example.private", key: "owner", text: "synthetic private text" },
    ]);
    await f.data.delete("project", true);
    await f.data.seal("project");
    await expect(saving.storage("project", "example.private").write("owner", "late private text")).rejects.toThrow(
      "independently local",
    );
  } finally {
    await f.close();
  }
});

test("conversion seals survive restart and another device never receives private content", async () => {
  const f = await fixture();
  const second = await fixture();
  try {
    await f.data.storage("project", "example.disabled").write("source", "synthetic provenance");
    await f.data.storage("project", "example.disabled").delete("source");
    await expect(f.data.seal("project")).rejects.toThrow("Export or delete");
    await f.data.delete("project", true);
    const restarted = createProjectPrivateData(f.input);
    await restarted.seal("project");
    await restarted.delete("project", true);
    await expect(restarted.storage("project", "example.disabled").write("source", "revived")).rejects.toThrow();
    expect(await second.data.storage("project", "example.disabled").read("source")).toBeUndefined();
    const [project] = await readdir(f.privateRoot);
    const files = await readdir(join(f.privateRoot, project!));
    expect(files).toEqual(["manifest.json"]);
    expect(await readFile(join(f.privateRoot, project!, "manifest.json"), "utf8")).not.toContain("synthetic");
  } finally {
    await Promise.all([f.close(), second.close()]);
  }
});

test("unknown guard state requires explicit owner deletion before sharing", async () => {
  const f = await fixture();
  try {
    await f.data.storage("project", "example.absent").write("owner", "synthetic");
    const [project] = await readdir(f.privateRoot);
    const path = join(f.privateRoot, project!, "manifest.json");
    await writeFile(path, "invalid manifest");
    await expect(f.data.seal("project")).rejects.toThrow();
    await expect(f.data.storage("project", "example.absent").write("owner", "new")).rejects.toThrow();
    await f.data.delete("project", true);
    await f.data.seal("project");
  } finally {
    await f.close();
  }
});

test("interrupted owner deletion and missing manifests stay fenced after restart", async () => {
  const f = await fixture();
  try {
    await f.data.storage("project", "example.disabled").write("owner", "synthetic private bytes");
    const [project] = await readdir(f.privateRoot);
    const path = join(f.privateRoot, project!, "manifest.json");
    // The durable state between sealing deletion and removing the private file.
    await writeFile(path, JSON.stringify({ sealed: true, decisionRequired: true, entries: [] }));
    const restarted = createProjectPrivateData(f.input);
    await expect(restarted.seal("project")).rejects.toThrow();
    await rm(path);
    await expect(restarted.seal("project")).rejects.toThrow();
    await restarted.delete("project", true);
    await restarted.seal("project");
  } finally {
    await f.close();
  }
});

test("owner export freezes competing writes and preserves data until explicit deletion", async () => {
  const f = await fixture();
  try {
    await f.data.storage("project", "example.private").write("opaque-key", "synthetic export");
    await expect(f.data.export("project", false)).rejects.toThrow();
    expect(await f.data.export("project", true)).toEqual([
      { extensionId: "example.private", key: "opaque-key", text: "synthetic export" },
    ]);
    await expect(f.data.storage("project", "example.private").write("late", "late write")).rejects.toThrow();
    await expect(f.data.storage("project", "example.private").delete("opaque-key")).rejects.toThrow(
      "independently local",
    );
    await expect(f.data.seal("project")).rejects.toThrow();
    expect(await createProjectPrivateData(f.input).export("project", true)).toEqual([
      { extensionId: "example.private", key: "opaque-key", text: "synthetic export" },
    ]);
  } finally {
    await f.close();
  }
});

test("a refused share only undoes its own seal", async () => {
  const f = await fixture();
  const write = () => f.data.storage("project", "example.private").write("owner", "text");
  try {
    for (const decide of [f.data.export, f.data.delete]) {
      await f.data.seal("project");
      await decide("project", true);
      await f.data.unseal("project");
      await expect(write()).rejects.toThrow("independently local");
      await rm(f.privateRoot, { recursive: true });
    }
    await f.data.seal("project");
    await f.data.unseal("project");
    await write();
  } finally {
    await f.close();
  }
});

test("owner export keeps saved entries available after an interrupted first write", async () => {
  const f = await fixture();
  try {
    const storage = f.data.storage("project", "example.private");
    await storage.write("saved", "saved text");
    await storage.write("pending", "unfinished text");
    const [project] = await readdir(f.privateRoot);
    const pendingFile = createHash("sha256")
      .update(JSON.stringify(["example.private", "pending"]))
      .digest("hex");
    await rm(join(f.privateRoot, project!, pendingFile));

    const restarted = createProjectPrivateData(f.input);
    expect(await restarted.storage("project", "example.private").read("pending")).toBeUndefined();
    expect(await restarted.export("project", true)).toEqual([
      { extensionId: "example.private", key: "saved", text: "saved text" },
    ]);
    await expect(restarted.seal("project")).rejects.toThrow("Export or delete");
  } finally {
    await f.close();
  }
});

test("project removal allows status checks, rejects concurrent writes, and releases admission after failure", async () => {
  const f = await fixture();
  try {
    const otherOwner = createProjectPrivateData(f.input);
    const storage = otherOwner.storage("project", "example.private");
    await expect(
      f.data.withProjectRemoval("project", async () => {
        expect(await otherOwner.status("project", true)).toMatchObject({ entries: [] });
        await expect(otherOwner.status("project", false)).rejects.toThrow("owner dashboard");
        await expect(storage.write("key", "late write")).rejects.toThrow("being removed");
        throw new Error("Cleanup failed");
      }),
    ).rejects.toThrow("Cleanup failed");

    await storage.write("key", "synthetic private data");
    expect(await f.data.withProjectRemoval("project", async () => "removed")).toBeNull();
    expect(await storage.read("key")).toBe("synthetic private data");
  } finally {
    await f.close();
  }
});
