import { expect, test } from "bun:test";
import { parseRecordSkill } from "./values";

const skill = { name: "review", description: "Review changes", files: { "SKILL.md": "# Review\n" } };

test("skill items accept inline text and typed asset files within the total byte limit", () => {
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
  { ...skill, files: { "SKILL.md": "x".repeat(1024 * 1024 + 1) } },
  { ...skill, files: { "SKILL.md": "é".repeat(512 * 1024 + 1) } },
  { ...skill, files: { ...skill.files, asset: { $asset: { sha256: "bad", byteLength: 1, mediaType: "text/plain" } } } },
  {
    ...skill,
    files: {
      ...skill.files,
      asset: { $asset: { sha256: "a".repeat(64), byteLength: 1024 * 1024, mediaType: "text/plain" } },
    },
  },
];
test.each(
  invalidSkills,
)("invalid paths, missing entry points and oversized content are never catalog skills", (value) => {
  expect(() => parseRecordSkill(value)).toThrow();
});
