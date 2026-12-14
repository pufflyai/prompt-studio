import { expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceManifest } from "./build";

test.skipIf(process.platform !== "win32")(
  "publishes a manifest after a Windows reader closes it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "pstdio-manifest-replace-"));
    try {
      const target = join(root, "manifest.json");
      const source = join(root, "staged.json");
      await writeFile(target, '{"build":1}');
      await writeFile(source, '{"build":2}');
      const reader = Bun.spawn(
        [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "$file = [IO.File]::Open($env:PSTDIO_TEST_MANIFEST, 'Open', 'Read', 'ReadWrite'); " +
            "try { [Console]::WriteLine('ready'); [void][Console]::ReadLine() } finally { $file.Dispose() }",
        ],
        { env: { ...process.env, PSTDIO_TEST_MANIFEST: target }, stdin: "pipe", stdout: "pipe", stderr: "inherit" },
      );
      try {
        const stdout = reader.stdout.getReader();
        const decoder = new TextDecoder();
        let ready = "";
        try {
          while (!ready.includes("\n")) {
            const { done, value } = await stdout.read();
            if (done) break;
            ready += decoder.decode(value, { stream: true });
          }
        } finally {
          stdout.releaseLock();
        }
        expect(ready.trim()).toBe("ready");

        let previousManifest: string | undefined;
        // Release the real file handle only after Windows rejects the first rename.
        const wait = spyOn(Bun, "sleep").mockImplementationOnce(async () => {
          previousManifest = await readFile(target, "utf8");
          reader.stdin.end();
          expect(await reader.exited).toBe(0);
        });
        try {
          await replaceManifest(source, target);
        } finally {
          wait.mockRestore();
        }
        expect(previousManifest).toBe('{"build":1}');
        expect(await readFile(target, "utf8")).toBe('{"build":2}');
      } finally {
        if (reader.exitCode === null) reader.kill();
        await reader.exited;
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
