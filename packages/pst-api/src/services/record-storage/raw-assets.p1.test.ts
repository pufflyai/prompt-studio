import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { assetBytePaths } from "pstdio-storage/testing";
import { createSpaceAssetTransfers } from "../records/assets";
import { requestHash } from "../records/identity";
import { internalAssetByteOwner } from "./asset-identity";
import { rawAssetFixture as fixture } from "./raw-assets.fixture";

const asset = (text: string) => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  byteLength: Buffer.byteLength(text),
  mediaType: "text/plain",
});
const stream = (text: string) => new Blob([text]).stream();

test("raw Records downloads resume after restart without sharing public transfer identity", async () => {
  const f = await fixture();
  try {
    const expected = asset("abcdef");
    await expect(
      f.raw.receive(
        expected,
        async () =>
          new ReadableStream<Uint8Array>(
            {
              start(controller) {
                controller.enqueue(new TextEncoder().encode("abc"));
              },
              pull(controller) {
                controller.error(new DOMException("interrupted", "AbortError"));
              },
            },
            { highWaterMark: 0 },
          ),
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    const operationId = requestHash(["original", expected]);
    const publicTransfers = createSpaceAssetTransfers(f.input);
    await publicTransfers.begin(operationId, asset("public"));
    await publicTransfers.append(operationId, 0, stream("pub"));
    await publicTransfers.cancel(operationId);
    await f.reopen();
    let offset = -1;
    await f.raw.receive(expected, async (saved: number) => {
      offset = saved;
      return stream("abcdef".slice(saved));
    });
    expect(offset).toBe(3);
    expect(await new Response(await f.raw.read(expected)).text()).toBe("abcdef");
    expect(await publicTransfers.get(operationId)).toMatchObject({ status: "cancelled" });
    await f.raw.receive(expected, async () => {
      throw new Error("complete bytes must not download again");
    });
  } finally {
    await f.close();
  }
});

test("raw receipt failure preserves published bytes and repairs the same transfer after reopening", async () => {
  const f = await fixture();
  const sqlite = new Database(f.path);
  try {
    const expected = asset("verified");
    await expect(
      f.raw.receive(expected, async () => {
        sqlite.exec(
          "CREATE TRIGGER deny_raw_finish BEFORE INSERT ON staged BEGIN SELECT RAISE(ABORT, 'raw receipt denied'); END",
        );
        return stream("verified");
      }),
    ).rejects.toThrow("raw receipt denied");
    expect(await new Response(await f.raw.read(expected)).text()).toBe("verified");
    sqlite.exec("DROP TRIGGER deny_raw_finish");
    await f.reopen();
    await f.raw.receive(expected, async () => {
      throw new Error("published bytes must repair without re-download");
    });
    await f.raw.verifyComplete([expected]);
  } finally {
    sqlite.close();
    await f.close();
  }
});

test("raw verification preserves corrupt immutable bytes and exposes stream integrity errors", async () => {
  const f = await fixture();
  try {
    const expected = asset("correct");
    await f.raw.receive(expected, async () => stream("correct"));
    const files: string[] = [];
    const walk = async (directory: string) => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) await walk(path);
        else files.push(path);
      }
    };
    await walk(join(f.root, "asset-bytes"));
    const version = files.find((path) => path.endsWith(Buffer.from(expected.sha256).toString("base64url")))!;
    await writeFile(version, "invalid");
    await expect(f.raw.verifyComplete([expected])).rejects.toThrow("integrity");
    await expect(new Response(await f.raw.read(expected)).text()).rejects.toThrow("integrity");
    await expect(
      f.raw.receive(expected, async () => {
        throw new Error("must not replace corrupt evidence");
      }),
    ).rejects.toThrow("integrity");
    expect(await readFile(version, "utf8")).toBe("invalid");
  } finally {
    await f.close();
  }
});

test("raw source ownership ends when a disk failure prevents opening the admitted transfer", async () => {
  const f = await fixture();
  const expected = asset("abc");
  const path = assetBytePaths(f.root, internalAssetByteOwner(f.input.owner)).transfer(
    requestHash(["original", expected]),
  );
  let cancelled = false;
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("a"));
    },
    cancel() {
      cancelled = true;
    },
  });
  try {
    await expect(
      f.raw.receive(expected, async () => {
        await mkdir(dirname(dirname(path)), { recursive: true });
        await writeFile(dirname(path), "transfer directory unavailable after source admission");
        return source;
      }),
    ).rejects.toThrow();
    expect(cancelled).toBe(true);
    expect(source.locked).toBe(false);
  } finally {
    await f.close();
  }
});
