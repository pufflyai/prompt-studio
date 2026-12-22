import { dlopen, ptr } from "bun:ffi";
import { expect, spyOn, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, toNamespacedPath } from "node:path";
import { createIndexNodeFiles } from "./index-node-files";

const openReader = (path: string) => {
  const kernel = dlopen("kernel32.dll", {
    CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "ptr"], returns: "i64" },
    CloseHandle: { args: ["i64"], returns: "bool" },
    GetLastError: { args: [], returns: "u32" },
  });
  const name = Buffer.from(`${toNamespacedPath(path)}\0`, "utf16le");
  // GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, OPEN_EXISTING. Omit FILE_SHARE_DELETE to block rename.
  const handle = kernel.symbols.CreateFileW(ptr(name), 0x80000000, 1 | 2, null, 3, 0, null);
  if (handle === -1n) {
    const error = kernel.symbols.GetLastError();
    kernel.close();
    throw new Error(`Opening the index node failed (Windows error ${error}).`);
  }

  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    try {
      expect(kernel.symbols.CloseHandle(handle)).toBe(true);
    } finally {
      kernel.close();
    }
  };
};

test.skipIf(process.platform !== "win32")(
  "log edge publication preserves the previous node until a Windows reader releases it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "index-node-reader-"));
    try {
      const files = createIndexNodeFiles(root);
      const owner = { workbenchId: "project", extensionId: "example.history" };
      const id = "index-node-reader";
      const before = { bytes: new Uint8Array([1, 2, 3]), children: null };
      const after = { ...before, children: [{ blobId: "index-node-child", byteLength: 4 }] };
      await files.create(owner, "logs", id, before);
      const entries = await readdir(root, { recursive: true, withFileTypes: true });
      const node = entries.find((entry) => entry.isFile())!;
      const close = openReader(join(node.parentPath, node.name));
      try {
        // Release the reader only after Windows refuses the replacement.
        const wait = spyOn(Bun, "sleep").mockImplementationOnce(async () => {
          expect(await files.read(owner, "logs", id)).toEqual(before);
          close();
        });
        try {
          await files.write(owner, "logs", id, after);
        } finally {
          wait.mockRestore();
        }
      } finally {
        close();
      }
      expect(await files.read(owner, "logs", id)).toEqual(after);

      const hold = openReader(join(node.parentPath, node.name));
      try {
        await expect(files.write(owner, "logs", id, before)).rejects.toThrow();
      } finally {
        hold();
      }
      expect(await files.read(owner, "logs", id)).toEqual(after);
      expect(await readdir(node.parentPath)).toEqual([node.name]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
