import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

test("projection repair pages independent qualified copies by project and item and tears down one project", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    for (const project of ["p", "q"]) {
      local.projects.create({ id: project, name: project });
      for (let i = 0; i < 4; i++)
        local.projections.put({
          project_id: project,
          item_id: `owner:item:field:copy-${i}`,
          path: `/copy-${i}.md`,
          root: `/workspace-${i}`,
          baseline_sha256: `baseline-${i}`,
          pending_sha256: i % 2 ? `pending-${i}` : null,
        });
    }
    const seen: string[] = [];
    let after: { projectId: string; itemId: string } | undefined;
    while (true) {
      const page = local.projections.page({ limit: 1, pendingOnly: true, after });
      if (!page.length) break;
      expect(page).toHaveLength(1);
      const last = page.at(-1)!;
      seen.push(`${last.project_id}/${last.item_id}`);
      after = { projectId: last.project_id, itemId: last.item_id };
    }
    expect(seen).toEqual(["p", "q"].flatMap((project) => [1, 3].map((i) => `${project}/owner:item:field:copy-${i}`)));
    expect(local.projections.page({ projectId: "q", limit: 2 }).map(({ baseline_sha256 }) => baseline_sha256)).toEqual([
      "baseline-0",
      "baseline-1",
    ]);
    local.projections.removeProject("p");
    expect(local.projections.page({ projectId: "p", limit: 200 })).toEqual([]);
    expect(local.projections.page({ limit: 200 })).toHaveLength(4);
    expect(() => local.projections.page({ limit: 201 })).toThrow("page");
  } finally {
    connection.close();
  }
});
