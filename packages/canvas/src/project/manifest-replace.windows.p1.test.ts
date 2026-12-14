import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { replaceManifest } from "./build";

test.skipIf(process.platform !== "win32")(
  "publishes a manifest after a Windows reader closes it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "pstdio-manifest-replace-"));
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
    let publishing: Promise<void> | undefined;
    try {
      const { value } = await reader.stdout.getReader().read();
      expect(new TextDecoder().decode(value).trim()).toBe("ready");
      publishing = replaceManifest(source, target);
      const outcomeWhileOpen = await Promise.race([
        publishing.then(
          () => "published",
          () => "failed",
        ),
        Bun.sleep(40).then(() => "waiting"),
      ]);
      const previousManifest = await readFile(target, "utf8");
      reader.stdin.end();
      await reader.exited;
      await publishing;
      expect(outcomeWhileOpen).toBe("waiting");
      expect(previousManifest).toBe('{"build":1}');
      expect(await readFile(target, "utf8")).toBe('{"build":2}');
    } finally {
      reader.kill();
      await reader.exited;
      await publishing?.catch(() => {});
      await rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
