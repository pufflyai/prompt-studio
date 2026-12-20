import { expect, test } from "bun:test";
import { parseRecordSkill } from "./values";

const skill = { name: "review", description: "Review changes", files: { "SKILL.md": "# Review\n" } };

test("skill items accept inline text and typed asset files", () => {
  expect(parseRecordSkill(skill)).toEqual(skill);
  expect(
    parseRecordSkill({
      ...skill,
      files: {
        ...skill.files,
        "guides/example.md": {
          $asset: {
            sha256: "a".repeat(64),
            byteLength: 3,
            mediaType: "text/markdown",
          },
        },
      },
    }).files["guides/example.md"],
  ).toMatchObject({ $asset: { byteLength: 3 } });
});

const invalidSkills: unknown[] = [
  { ...skill, name: "../escape" },
  { ...skill, name: "" },
  { ...skill, files: {} },
  { ...skill, files: { ...skill.files, "../escape": "bad" } },
  { ...skill, files: { ...skill.files, "/absolute": "bad" } },
  { ...skill, files: { ...skill.files, "a\\b": "bad" } },
  { ...skill, files: { ...skill.files, "a/./b": "bad" } },
  { ...skill, files: { ...skill.files, "A.md": "one", "a.md": "two" } },
  { ...skill, files: { ...skill.files, guide: "file", "guide/example.md": "child" } },
  { ...skill, files: { ...skill.files, "SKILL.md/child": "file under entry point" } },
  { ...skill, files: { ...skill.files, asset: { $asset: { sha256: "bad", byteLength: 1, mediaType: "text/plain" } } } },
];
test.each(
  invalidSkills,
)("invalid paths, missing entry points and invalid references are never catalog skills", (value) => {
  expect(() => parseRecordSkill(value)).toThrow();
});

test("the skill parser does not impose a file or aggregate byte cap", () => {
  const content = "é".repeat(550_000);
  const asset = { $asset: { sha256: "a".repeat(64), byteLength: 8_000_000, mediaType: "text/plain" } };
  expect(parseRecordSkill({ ...skill, files: { "SKILL.md": content, "guide.txt": asset } }).files).toEqual({
    "SKILL.md": content,
    "guide.txt": asset,
  });
});
