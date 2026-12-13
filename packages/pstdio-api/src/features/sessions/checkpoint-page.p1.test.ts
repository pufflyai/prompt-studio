import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCheckpointPage } from "./checkpoint-page";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});
async function checkpoint(values: unknown[]) {
  const root = await mkdtemp(join(tmpdir(), "pstdio-history-page-"));
  roots.push(root);
  const path = join(root, "checkpoint.json");
  await writeFile(path, JSON.stringify(values));
  return path;
}

test("pages JSON values containing escaped delimiters without loading the complete checkpoint", async () => {
  const values = Array.from({ length: 100 }, (_, id) => ({
    id: String(id),
    parts: [{ type: "text", text: 'a }, [ \\" 😀' }],
  }));
  const path = await checkpoint(values);
  const first = await readCheckpointPage(path, { limit: 3, maxScanBytes: 1024, maxValueBytes: 256 });
  expect(first.values).toEqual(values.slice(0, 3));
  expect(first.scannedBytes).toBeLessThanOrEqual(1024);
  expect(first.cursor).not.toBeNull();
  const second = await readCheckpointPage(path, {
    limit: 3,
    maxScanBytes: 1024,
    maxValueBytes: 256,
    cursor: first.cursor!,
  });
  expect(second.values).toEqual(values.slice(3, 6));
});

test("skips oversized values within a finite scan budget and resumes through metadata-only cursors", async () => {
  const path = await checkpoint([{ huge: "x".repeat(10_000) }, { id: "after" }]);
  let page = await readCheckpointPage(path, { limit: 2, maxScanBytes: 1024, maxValueBytes: 256 });
  expect(page.values).toEqual([]);
  let omitted = page.omittedValues;
  const values = [...page.values];
  for (let index = 0; index < 12 && page.cursor; index++) {
    page = await readCheckpointPage(path, { limit: 2, maxScanBytes: 1024, maxValueBytes: 256, cursor: page.cursor });
    expect(page.scannedBytes).toBeLessThanOrEqual(1024);
    omitted += page.omittedValues;
    values.push(...page.values);
  }
  expect(values).toEqual([{ id: "after" }]);
  expect(omitted).toBe(1);
  expect(page.cursor).toBeNull();
});

test("restarts an incomplete bounded value at its boundary without losing Unicode", async () => {
  const values = [
    { id: "1", text: "a".repeat(100) },
    { id: "2", text: "😀".repeat(30) },
  ];
  const path = await checkpoint(values);
  const first = await readCheckpointPage(path, { limit: 5, maxScanBytes: 160, maxValueBytes: 150 });
  expect(first.values).toEqual([values[0]]);
  const second = await readCheckpointPage(path, {
    limit: 5,
    maxScanBytes: 160,
    maxValueBytes: 150,
    cursor: first.cursor!,
  });
  expect(second.values).toEqual([values[1]]);
});

test("refuses malformed separators and trailing source data", async () => {
  for (const text of ['[{"id":"a"}{"id":"b"}]', '[{"id":"a"},]', '[{"id":"a"}]secret']) {
    const path = await checkpoint([]);
    await writeFile(path, text);
    await expect(readCheckpointPage(path, { limit: 50, maxScanBytes: 1024, maxValueBytes: 512 })).rejects.toThrow();
  }
});
