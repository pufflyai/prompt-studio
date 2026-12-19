import { expect, test } from "bun:test";
import { nativeSourceGroups, selectWindowsSourceContracts } from "./native-source-coverage";
import { selectEditedTests } from "./test-selection";

test("the native matrix assigns every Windows contract once and balances filesystem work", () => {
  const files = Array.from({ length: 13 }, (_, i) => `packages/files/watcher-${i}.p0.test.ts`);
  const processFile = "packages/files/process-command.p1.test.ts";
  const input = [...files, processFile, "packages/e2e/src/ui/unrelated.p2.spec.ts"];
  const groups = nativeSourceGroups.map((group) => selectWindowsSourceContracts(input, group));
  expect(groups.flat().sort()).toEqual([...files, processFile].sort());
  expect(Math.max(...groups.map((group) => group.length))).toBeLessThanOrEqual(4);
});

test("edited app files spread across the same worker count without losing any scenarios", () => {
  const files = Array.from({ length: 13 }, (_, i) => `packages/e2e/src/ui/app-${i}.p2.spec.ts`);
  const shards = selectEditedTests(files, []).map((row) => JSON.parse(row.files) as string[]);
  expect(shards.map((shard) => shard.length).sort()).toEqual([6, 7]);
  expect(shards.flat().sort()).toEqual(files.sort());
});
