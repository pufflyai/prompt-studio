import { afterEach, expect, test } from "bun:test";
import type { NavigationTarget } from "@pstdio/sdk/extensions";
import type { Skill } from "@pstdio/sdk/resources";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import extension from "./extension";
import { commands } from "./src/browser";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
const skillStorage = () => {
  const fixture = createMemoryRecords({ kinds: extension.storage?.kinds ?? {}, projectId: "project" });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});

const skill: Skill = {
  id: "skill-id",
  project_id: "project",
  name: "review",
  title: "Review",
  description: "Review a change",
  source_kind: "project",
  editable: true,
  files: [
    { path: "SKILL.md", content: "# Review", encoding: "utf8" },
    { path: "references/examples.md", content: "# Examples", encoding: "utf8" },
  ],
  created_at: "",
  updated_at: "",
  deleted_at: null,
};
const context = () =>
  makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: { name: "review" },
    overrides: { skills: { list: async () => [skill] } },
  });

test("opens a project skill from its browser tree and reads its files through the CLI command", async () => {
  const tree = extension.views?.find((view) => view.id === "skill-list")?.body;
  if (tree?.kind !== "tree") throw new Error("Skills need a navigation tree");
  const sections = await tree.body(context());
  expect(sections[0]?.nodes[0]).toMatchObject({
    id: "skill-id",
    label: "Review",
    resource: { id: "skill-id", projectId: "project" },
    target: { kind: "page", page: { id: "skill" }, resource: { id: "skill-id" } },
  });
  expect(await commands.read.run(context(), { name: "review" })).toEqual(skill);
});

test("opens each extension's skill when two extensions provide the same name", async () => {
  const duplicate = {
    ...skill,
    id: "other-skill-id",
    source_kind: "extension" as const,
    extension_id: "other.extension",
    files: [{ path: "SKILL.md", content: "# Other review", encoding: "utf8" as const }],
  };
  const ctx = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: { skills: { list: async () => [skill, duplicate] } },
  });
  const tree = extension.views?.find((view) => view.id === "skill-list")?.body;
  if (tree?.kind !== "tree") throw new Error("Skills need a navigation tree");
  const sections = await tree.body(ctx);
  const nodes = sections.flatMap((section) => section.nodes);
  expect(nodes.map((node) => node.id)).toEqual([skill.id, duplicate.id]);
  const view = extension.views?.find((view) => view.id === "skill")?.body;
  if (view?.kind !== "file") throw new Error("Skills need a native file view");
  const loaded = await view.load(ctx, { renderer: { rendererId: "skill", resource: nodes[1]!.resource } });
  expect(loaded).toMatchObject({ content: "# Other review" });
  expect(await commands.read.run(ctx, { name: "review" })).toEqual(skill);
});

test("selects the first skill when opening the browser without a selection", async () => {
  expect(await commands.read.run(context(), {})).toEqual(skill);
});

test("reads a supporting file through the native file view using the page route", async () => {
  const view = extension.views?.find((view) => view.id === "skill")?.body;
  if (view?.kind !== "file") throw new Error("Skills need a native file view");
  const loaded = await view.load(context(), {
    renderer: {
      rendererId: "skill",
      resource: { type: "skill", id: "review" },
      pageParams: { file: "references/examples.md" },
    },
  });
  expect(loaded).toMatchObject({
    fileName: "references/examples.md",
    filePath: "references/examples.md",
    content: "# Examples",
    editable: false,
  });
});

test("groups skills by source extension display name and keeps project skills separate", async () => {
  const tree = extension.views?.find((view) => view.id === "skill-list")?.body;
  if (tree?.kind !== "tree") throw new Error("Skills need a navigation tree");
  const installed = (id: string, displayName: string) => ({
    id,
    projectId: "project",
    extensionId: id,
    installedExtensionId: id,
    installName: id,
    name: id,
    displayName,
    sourcePath: "/extensions",
    scope: "global" as const,
    status: "loaded" as const,
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  });
  const ctx = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: {
      skills: {
        list: async () => [
          { ...skill, id: "canvas-id", name: "canvas", source_kind: "extension", extension_id: "pstdio.canvas" },
          skill,
          {
            ...skill,
            id: "ticket-id",
            name: "create-ticket",
            source_kind: "extension",
            extension_id: "pstdio.pstdio-skills",
          },
          {
            ...skill,
            id: "proposal-id",
            name: "create-proposal",
            source_kind: "extension",
            extension_id: "pstdio.pstdio-skills",
          },
        ],
      },
      extensions: {
        list: async () => ({
          marketplace: [],
          extensions: [
            installed("pstdio.canvas", "UI Canvas"),
            installed("pstdio.pstdio-skills", "Prompt Studio Skills"),
          ],
        }),
        install: async () => {},
      },
    },
  });
  const sections = await tree.body(ctx);
  expect(
    sections.map((section) => ({
      label: typeof section.label === "string" ? section.label : section.label?.default,
      names: section.nodes.map((node) => node.resource?.id),
    })),
  ).toEqual([
    { label: "UI Canvas", names: ["canvas-id"] },
    { label: "Project", names: ["skill-id"] },
    { label: "Prompt Studio Skills", names: ["ticket-id", "proposal-id"] },
  ]);
});

test("opens an empty browser when the project has no skills", async () => {
  const empty = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: { skills: { list: async () => [] } },
  });
  expect(await commands.read.run(empty, {})).toBeNull();
});

test("opens the first skill in one navigation without an intermediate landing", async () => {
  const opened: NavigationTarget[] = [];
  const ctx = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: {
      skills: { list: async () => [skill] },
      navigation: {
        open: (target) => {
          opened.push(target);
        },
      },
    },
  });
  await commands.open.run(ctx, {});
  expect(opened).toEqual([
    {
      kind: "page",
      page: { kind: "page", id: "skill" },
      resource: { type: "skill", id: skill.id, label: skill.title, projectId: "project", extensionId: ctx.extensionId },
    },
  ]);
});

test("opens the empty Skills landing when no skills are available", async () => {
  const opened: NavigationTarget[] = [];
  const ctx = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: {
      skills: { list: async () => [] },
      navigation: {
        open: (target) => {
          opened.push(target);
        },
      },
    },
  });
  await commands.open.run(ctx, {});
  expect(opened).toEqual([{ kind: "page", page: { kind: "page", id: "skills" } }]);
});

test("a failed initial skill lookup leaves navigation unchanged and can be retried", async () => {
  const opened: NavigationTarget[] = [];
  let attempts = 0;
  const ctx = makeCommandContext({
    storage: skillStorage(),
    projectId: "project",
    params: {},
    overrides: {
      skills: {
        list: async () => {
          if (++attempts === 1) throw new Error("Catalog unavailable");
          return [skill];
        },
      },
      navigation: {
        open: (target) => {
          opened.push(target);
        },
      },
    },
  });
  await expect(commands.open.run(ctx, {})).rejects.toThrow("Catalog unavailable");
  expect(opened).toHaveLength(0);
  await commands.open.run(ctx, {});
  expect(opened).toHaveLength(1);
});

test("the browser contributes migrated project skills from its indexed skill records", () => {
  expect(extension.storage?.kinds.skill).toEqual({ indexes: [{ equality: ["name"] }] });
  expect(extension.skills).toContainEqual(
    expect.objectContaining({ id: "project-skills", from: { records: { kind: "skill" } } }),
  );
});
