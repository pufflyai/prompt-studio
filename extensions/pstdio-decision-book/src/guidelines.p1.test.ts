import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guideLink, linkedMarkdown, sectionId } from "./guide-links";
import { readGuidelines } from "./guidelines";

test("guides come from the project's guidance folder, in number order, with their use from AGENTS.md", async () => {
  const root = await mkdtemp(join(tmpdir(), "guidelines-"));
  try {
    expect(await readGuidelines(root)).toEqual([]);
    await mkdir(join(root, "docs/guidance"), { recursive: true });
    await writeFile(join(root, "docs/guidance/0010-late.md"), "No heading here");
    await writeFile(join(root, "docs/guidance/0002-design.md"), "# Design workflow\n\nStart here.\n");
    await writeFile(join(root, "docs/guidance/notes.txt"), "Not a guide");
    expect((await readGuidelines(root)).map((guide) => guide.when)).toEqual([undefined, undefined]);
    await writeFile(
      join(root, "AGENTS.md"),
      "| Guide | When to use |\n| --- | --- |\n| [Design](docs/guidance/0002-design.md)   | Changing UI.   |\n",
    );
    expect(await readGuidelines(root)).toEqual([
      {
        id: "0002-design",
        number: "0002",
        title: "Design workflow",
        when: "Changing UI.",
        content: "# Design workflow\n\nStart here.\n",
      },
      { id: "0010-late", number: "0010", title: "0010-late", content: "No heading here" },
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("links between guides open the guide, and links to other project files show their path", () => {
  expect(guideLink("0004-ci.md#4-review-scope")).toEqual({ guide: "0004-ci", section: "4-review-scope" });
  expect(guideLink("#7-starting-work")).toEqual({ section: "7-starting-work" });
  expect(guideLink("https://example.com/0004-ci.md")).toBeUndefined();
  expect(sectionId("4. Review scope")).toBe("4-review-scope");
  const text =
    "See [CI](0004-ci.md), [the book](../decision-book/book.json), [`x`](https://example.com) and [AGENTS.md](../../AGENTS.md).";
  expect(linkedMarkdown(text)).toBe(
    "See [CI](0004-ci.md), the book (`docs/decision-book/book.json`), [`x`](https://example.com) and `AGENTS.md`.",
  );
});
