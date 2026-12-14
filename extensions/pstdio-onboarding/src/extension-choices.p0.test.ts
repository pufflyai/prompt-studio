import { expect, test } from "bun:test";
import { resolveExtensionChoices, resolveWorkExtensionSections } from "./catalog";
import { previewExtensions } from "./preview-inventory";

test("uses current default-extension names and icons from the catalog with installed-icon precedence", () => {
  const inventory = {
    extensions: [{ extensionId: "pstdio.notes", icon: "installed-notes" }],
    marketplace: previewExtensions,
  };
  const choices = resolveExtensionChoices(inventory);
  for (const name of ["base-themes", "skills", "planner", "artifacts", "pstdio-skill-browser"]) {
    const entry = previewExtensions.find((e) => e.installName === name)!;
    expect(choices[name]).toEqual({ name: entry.displayName, icon: entry.icon });
  }
  expect(choices.notes.icon).toBe("installed-notes");
});

test("work areas show shared tools once and keep packs out of every extension list", () => {
  const tool = { installName: "notes", extensionId: "alice.notes", displayName: "Notes" };
  const pack = { installName: "kit", extensionId: "alice.kit", displayName: "Kit", extensionPack: [tool.extensionId] };
  const sections = resolveWorkExtensionSections(
    ["coding", "planning"],
    {
      extensions: [
        { ...pack, enabled: true },
        { ...pack, extensionId: "example.other", installName: "other", enabled: false },
      ],
      marketplace: [
        tool,
        { ...pack, installed: true, extensionPack: ["alice.newer"] },
        {
          publisher: "alice",
          displayName: "More",
          installName: "more",
          extensionPack: [tool.extensionId, "alice.editor"],
        },
      ],
    },
    { coding: ["alice.more", pack.extensionId], planning: pack.extensionPack },
  );
  expect(sections.extensionsToAdd.map(({ key }) => key)).toEqual([tool.extensionId, "alice.editor"]);
  expect(sections.installedExtensions).toEqual([]);
  expect(sections.availableExtensions).toEqual([]);
});

test("qualified catalog install names resolve packs and their tools without separate IDs", () => {
  const sections = resolveWorkExtensionSections(
    ["coding"],
    {
      extensions: [],
      marketplace: [
        { installName: "alice.kit", displayName: "Kit", extensionPack: ["alice.notes"] },
        { installName: "alice.notes", displayName: "Notebook" },
      ],
    },
    { coding: ["alice.kit"], planning: [] },
  );
  expect(sections.extensionsToAdd.map(({ name }) => name)).toEqual(["Notebook"]);
  expect(sections.availableExtensions).toEqual([]);
});

test("a pack with no remaining members stays out of all tool lists", () => {
  const empty = { installName: "empty", extensionId: "alice.empty", displayName: "Empty", extensionPack: [] };
  const inventory = {
    extensions: [{ ...empty, enabled: true }],
    marketplace: [{ ...empty, installName: "more", extensionId: "alice.more" }],
  };
  const result = resolveWorkExtensionSections(["coding"], inventory, { coding: ["alice.empty"], planning: [] });
  expect(result).toEqual({ extensionsToAdd: [], installedExtensions: [], availableExtensions: [] });
});
