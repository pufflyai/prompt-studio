import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readReleaseNotes, selectHighlights } from "./release-highlight";

test("reads only the adopted package version, even when a newer release is on disk", async () => {
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  try {
    const file = join(dir, "CHANGELOG.md");
    expect(await readReleaseNotes(dir, "1.2.0")).toEqual([]);
    writeFileSync(
      file,
      "## 1.2.01\n- Future\n## 1.2.0\n\n_2026-08-21_\n### Patch Changes\n- a23be49: Pin **files** to the sidebar.\n## 1.0.0\n- Older",
    );
    expect(await readReleaseNotes(dir, "1.2.0")).toEqual([
      {
        summary: "Pin files to the sidebar.",
        date: "2026-08-21",
      },
    ]);
    expect(await readReleaseNotes(dir, "1.1.0")).toEqual([]);
    rmSync(file);
    writeFileSync(join(dir, "other"), "## 1.2.0\n- Private");
    symlinkSync(join(dir, "other"), file);
    expect(await readReleaseNotes(dir, "1.2.0")).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("package-specific changes take precedence over a shared release entry", () => {
  const common = { summary: "Shared shortcuts" };
  const planner = { summary: "Filter tickets" };
  const notes = { summary: "Create notes from the sidebar" };
  expect(selectHighlights([[common, planner], [common, notes], []])).toEqual([planner, notes, undefined]);
});
