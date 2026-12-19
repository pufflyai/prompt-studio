import { dlopen, ptr } from "bun:ffi";
import { expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, toNamespacedPath } from "node:path";
import { replaceManifest } from "./build";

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
    throw new Error(`Opening the manifest failed (Windows error ${error}).`);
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
  "publishes a manifest after a Windows reader closes it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "pstdio-manifest-replace-"));
    try {
      const target = join(root, "manifest.json");
      const source = join(root, "staged.json");
      await writeFile(target, '{"build":1}');
      await writeFile(source, '{"build":2}');
      const closeReader = openReader(target);
      try {
        let previousManifest: string | undefined;
        // Release the real file handle only after Windows rejects the first rename.
        const wait = spyOn(Bun, "sleep").mockImplementationOnce(async () => {
          previousManifest = await readFile(target, "utf8");
          closeReader();
        });
        try {
          await replaceManifest(source, target);
        } finally {
          wait.mockRestore();
        }
        expect(previousManifest).toBe('{"build":1}');
        expect(await readFile(target, "utf8")).toBe('{"build":2}');
      } finally {
        closeReader();
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
