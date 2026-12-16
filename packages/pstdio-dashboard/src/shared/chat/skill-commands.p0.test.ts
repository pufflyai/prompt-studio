import { expect, test } from "bun:test";
import { skillCommands } from "./skill-commands";

test("enabled project skills expand to editable prompts and cannot shadow account actions", () => {
  const skill = { name: "create-ticket", description: "Create a ticket", enabled: true, deletedAt: null };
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
  ).toEqual([{ name: "/create-ticket", description: skill.description, insertText: "Use the create-ticket skill" }]);
});
