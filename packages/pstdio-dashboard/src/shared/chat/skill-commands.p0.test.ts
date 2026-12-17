import { expect, test } from "bun:test";
import { loadSkillCommands, skillCommands } from "./skill-commands";

test("enabled project skills insert skill tokens and cannot shadow account actions", () => {
  const skill = {
    files: [
      { path: "notes.md", content: "Notes", encoding: "utf8" as const },
      { path: "SKILL.md", content: "Ticket instructions", encoding: "utf8" as const },
    ],
    name: "create-ticket",
    description: "Create a ticket",
    enabled: true,
    deletedAt: null,
  };
  expect(skillCommands([{ name: "local", description: "", deletedAt: null }]).map((item) => item.name)).toEqual([
    "/local",
  ]);
  expect(
    skillCommands([
      skill,
      skill,
      { ...skill, name: "disabled", enabled: false },
      { ...skill, name: "removed", deletedAt: "yesterday" },
      ...["login", "logout", "untrusted prompt"].map((name) => ({ ...skill, name })),
    ]),
  ).toEqual([
    {
      name: "/create-ticket",
      description: skill.description,
      skillName: "create-ticket",
      skillContent: "Ticket instructions",
    },
  ]);
});

test("later pages of project skills are searchable", async () => {
  const loaded = await loadSkillCommands(
    async (cursor) =>
      cursor
        ? { items: [{ name: "later", description: "Last skill", deletedAt: null }], nextCursor: null }
        : { items: [], nextCursor: "next" },
    new AbortController().signal,
  );
  expect(loaded.map((item) => item.name)).toEqual(["/later"]);
});
