import { describe, expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { cleanupLegacyWorkspaceStatus } from "./cleanup-legacy-workspace-status";
import { plannerStorage } from "./planner-storage.fixture";

describe("cleanupLegacyWorkspaceStatus", () => {
  test("removes only legacy workspace status storage and is idempotent", async () => {
    const storage = plannerStorage();
    const { records } = storage;
    const marker = projectRecordId(records.projectId, "workspace-status-definitions-initialized");
    const kinds = ["workspace-status-definitions", "workspace-status-values"];
    await records.commit({
      operationId: "import",
      edits: [
        { id: marker, kind: "setting", replace: { value: true } },
        { id: "keep", kind: "setting", replace: { value: "keep" } },
        { id: "ticket-1", kind: "ticket", replace: { id: "ticket-1" } },
        ...kinds.flatMap((kind) =>
          Array.from({ length: 203 }, (_, i) => ({
            id: projectCollectionItemId(records.projectId, kind, String(i)),
            kind,
            replace: { value: { id: String(i) } },
          })),
        ),
      ],
    });
    const query = records.query.bind(records);
    records.query = async (input) => {
      expect(input.limit).toBeLessThanOrEqual(100);
      return query(input);
    };
    await cleanupLegacyWorkspaceStatus(storage);
    await cleanupLegacyWorkspaceStatus(storage);
    expect((await records.get("keep"))?.value.value).toBe("keep");
    expect(await records.get(marker)).toBeUndefined();
    for (const kind of kinds) expect(await records.count({ kind })).toBe(0);
    expect((await records.get("ticket-1"))?.value.id).toBe("ticket-1");
  });
});
