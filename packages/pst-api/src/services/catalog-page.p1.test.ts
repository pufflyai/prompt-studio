import { expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { testWithProjectFixture } from "../test-utils/test-project-home";

const testCatalog = testWithProjectFixture(({ app, deps }, temp) => ({ app, deps, root: join(temp, "catalog") }));
testCatalog(
  "resolved provider, board and skill catalogs page beyond fifty without truncating legacy lists",
  async ({ app, deps, root }) => {
    const records = deps.extensionApiMode.storage === "records";
    mkdirSync(root);
    mkdirSync(join(root, "skills"));
    writeFileSync(join(root, "skills/SKILL.md"), "# Shared skill\n");
    const manifest = {
      name: "catalog-pages",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${deps.extensionApiMode.apiVersion}` },
    };
    writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
    const writeCatalog = (count: number) =>
      writeFileSync(
        join(root, "extension.ts"),
        `const ids=Array.from({length:${count}},(_,index)=>String(index).padStart(3,"0"));
export default {
 ${records ? `storage:${JSON.stringify({ kinds: { view: savedViewsKind } })},` : ""}
 workspaceTypes:ids.map(id=>({id,ref:{kind:"workspace-type",id},label:id,create:async()=>{throw Error("Unused");},resolve:async()=>{throw Error("Unused");}})),
 views:ids.map(id=>({id,ref:{kind:"view",id},title:id,body:{kind:"dataTable",${records ? 'views:{kind:"view"},' : ""}query:()=>({rows:[]})}})),
 skills:ids.map(id=>({id,ref:{kind:"skill",id},title:id,source:{kind:"package-asset",path:"./skills",baseUrl:import.meta.url}})),
};`,
      );
    writeCatalog(53);
    const project = await deps.projectService.create({ name: "Catalog pages" });
    const enabled = await app.request(`/v1/projects/${project.id}/extensions/installed/catalog-pages/enable`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Catalog pages",
        extensionId: "test.catalog-pages",
        manifest,
        name: "catalog-pages",
        sourceKind: "local_path",
        sourcePath: root,
        version: "1.0.0",
      }),
    });
    expect(enabled.status).toBe(200);
    // Records advances by storage kind. An active-only view page
    // can be empty, so only a null cursor establishes the end.
    const readPages = async (path: string, count: number, sparse = false) => {
      const items: { id: string; title?: string }[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const url = new URL(path, "http://localhost");
        if (cursor) url.searchParams.set("cursor", cursor);
        const response = await app.request(url.pathname + url.search);
        expect(response.status).toBe(200);
        const page = await response.json();
        if (!sparse) expect(page.items).toHaveLength(items.length ? count - 50 : 50);
        expect(page.items.length).toBeLessThanOrEqual(50);
        items.push(...page.items);
        cursor = page.nextCursor;
        if (cursor) {
          expect(seen.has(cursor)).toBe(false);
          seen.add(cursor);
          expect(seen.size).toBeLessThanOrEqual(count + 1);
        }
      } while (cursor);
      expect(cursor).toBeNull();
      expect(items).toHaveLength(count);
      expect(new Set(items.map((item) => item.id)).size).toBe(count);
      return items;
    };
    for (const [query, legacy, minimum] of [
      ["workspace-providers/query", "workspace-providers", 53],
      ["boards/query", "boards", 54],
      ["skills/query", "skills", 53],
    ] as const) {
      const base = `/v1/projects/${project.id}/`;
      const pageItems = await readPages(base + query, minimum);
      const ids = pageItems.map((item) => item.id);
      const full = await (await app.request(base + legacy)).json();
      expect(full).toHaveLength(minimum);
      expect(new Set(full.map((row: { id: string }) => row.id))).toEqual(new Set(ids));
    }
    if (records) {
      // Disabled entries use a position in the bounded window but return no file content.
      const skills = deps.skillService;
      await skills.setPreference(project.id, "000", { enabled: false });
      const start = await skills.query(project.id, { limit: 2 });
      expect(start.items.map((row) => row.name)).toEqual(["001"]);
      expect(start.nextCursor).toBeString();
      const next = await skills.query(project.id, { limit: 2, cursor: start.nextCursor! });
      expect(next.items.map((row) => row.name)).toEqual(["002", "003"]);
    }
    const createView = async (board: string, title: string) => {
      const response = await app.request(`/v1/projects/${project.id}/boards/test.catalog-pages.view.${board}/views`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title }),
      });
      expect(response.status).toBe(201);
    };
    await createView("000", "Still declared");
    for (let i = 0; i < 51; i++) await createView("052", `Orphan ${i}`);
    const { views } = await (
      await app.request(`/v1/projects/${project.id}/boards/test.catalog-pages.view.052/views`)
    ).json();
    expect(views).toHaveLength(52);
    const { instanceId } = await enabled.json();
    writeCatalog(52);
    const reload = await app.request(`/v1/projects/${project.id}/extensions/${instanceId}/reload`, { method: "POST" });
    expect(reload.status).toBe(200);
    const path = `/v1/projects/${project.id}/board-views/query?orphaned=true`;
    const orphans = await readPages(path, 52, records);
    const titles = orphans.map((item) => item.title);
    expect(new Set(titles)).toEqual(new Set(views.map((view: { title: string }) => view.title)));
  },
);
