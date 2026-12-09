import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { revisionSnapshot, revisionSnapshotLocation, revisionSnapshotSource } from "./revision-snapshot-path";

const root = resolve("generation");
const place = (...parts: string[]) => resolve("/", "installs", ...parts);

test("inputs share their closest common folder as the snapshot base", () => {
  const snapshot = revisionSnapshot(root, [
    place("ext"),
    place("ext", "node_modules", "dep"),
    place("shared", "tsconfig.json"),
  ]);
  expect(snapshot).toEqual({ root, base: place() });
  expect(revisionSnapshotLocation(snapshot, place("ext", "node_modules", "dep", "cli"))).toBe(
    join(root, "tree", "ext", "node_modules", "dep", "cli"),
  );
});

test("a folder whose name starts with two dots stays inside the base", () => {
  const snapshot = revisionSnapshot(root, [place("ext"), place("ext", "..cache", "file.js")]);
  expect(snapshot.base).toBe(place("ext"));
  expect(revisionSnapshotLocation(snapshot, place("ext", "..cache", "file.js"))).toBe(
    join(root, "tree", "..cache", "file.js"),
  );
});

test("a path outside the base keeps its volume-encoded location", () => {
  const snapshot = revisionSnapshot(root, [place("ext")]);
  const outside = resolve("/", "elsewhere", "module.js");
  expect(revisionSnapshotLocation(snapshot, outside)).toStartWith(join(root, "fs"));
  expect(revisionSnapshotLocation(snapshot, outside)).toEndWith(join("elsewhere", "module.js"));
});

test.skipIf(process.platform !== "win32")("inputs on different drives have no shared base", () => {
  expect(revisionSnapshot(root, [String.raw`Q:\ext`, String.raw`R:\deps\dep`])).toEqual({ root });
});

test.skipIf(process.platform !== "win32")("Windows path spelling differences share one base", () => {
  const snapshot = revisionSnapshot(root, [String.raw`Q:\Installs\Ext`, String.raw`q:\installs\ext\node_modules\dep`]);
  expect(snapshot.base?.toLowerCase()).toBe(String.raw`q:\installs\ext`);
});

test("a location in the snapshot maps back to the path it was copied from", () => {
  const snapshot = revisionSnapshot(root, [place("ext")]);
  for (const original of [place("ext", "node_modules", "dep", "index.js"), place("shared", "tsconfig.json")])
    expect(revisionSnapshotSource(snapshot, revisionSnapshotLocation(snapshot, original))?.toLowerCase()).toBe(
      original.toLowerCase(),
    );
  expect(revisionSnapshotSource(snapshot, resolve("unrelated"))).toBeUndefined();
});
