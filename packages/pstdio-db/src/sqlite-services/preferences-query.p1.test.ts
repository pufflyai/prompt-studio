import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "./core-services";

test("device preference queries page one exact canonical namespace without crossing scope or owner", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const { preferences } = createSqliteCoreServices(connection.db);
    const namespace = { scope: "device" as const, scope_id: "device-a", extension_id: "example.tools" };
    for (const key of ["a", "b", "c"]) preferences.set({ ...namespace, key }, key);
    preferences.set({ ...namespace, scope_id: "device-b", key: "a" }, "other device");
    preferences.set({ ...namespace, extension_id: "example.other", key: "a" }, "other owner");
    preferences.set({ ...namespace, scope: "global", key: "a" }, "other scope");
    const first = preferences.query({ ...namespace, limit: 2 });
    expect(first.rows.map(({ key, value }) => [key, value])).toEqual([
      ["a", "a"],
      ["b", "b"],
    ]);
    expect(typeof first.next).toBe("string");
    const last = preferences.query({ ...namespace, limit: 2, after: first.next! });
    expect(last.rows.map(({ key }) => key)).toEqual(["c"]);
    expect(last.next).toBeNull();
    expect(preferences.query({ ...namespace, limit: 2, afterKey: "b" }).rows.map(({ key }) => key)).toEqual(["c"]);
    expect(preferences.query({ ...namespace, limit: 1, keyPrefix: "c" }).rows.map(({ key }) => key)).toEqual(["c"]);
    expect(() =>
      preferences.query({ ...namespace, extension_id: "example.other", limit: 2, after: first.next! }),
    ).toThrow("another preference namespace");
    expect(() => preferences.query({ ...namespace, limit: 201 })).toThrow("page");
  } finally {
    connection.close();
  }
});

test("project preference pages retain canonical owners and filter prefixes before their bounded composite page", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    for (const id of ["p", "q"]) local.projects.create({ id, name: id });
    const { preferences } = local;
    for (const projectId of ["p", "q"])
      for (const scope of ["device", "project"] as const)
        for (const owner of ["a", "disabled-owner"]) {
          preferences.set(
            { scope, scope_id: projectId, extension_id: owner, project_id: projectId, key: "other:early" },
            "not requested",
          );
          preferences.set(
            { scope, scope_id: projectId, extension_id: owner, project_id: projectId, key: "skill:chosen" },
            owner,
          );
        }
    const seen: string[] = [];
    let after: string | undefined;
    do {
      const page = preferences.queryProject({ projectId: "p", keyPrefix: "skill:", limit: 1, after });
      expect(page.rows).toHaveLength(1);
      expect(page.rows[0]!.project_id).toBe("p");
      seen.push(JSON.stringify([page.rows[0]!.scope, page.rows[0]!.extension_id, page.rows[0]!.key]));
      after = page.next ?? undefined;
    } while (after);
    expect(seen).toEqual(
      ["device", "project"].flatMap((scope) =>
        ["a", "disabled-owner"].map((owner) => JSON.stringify([scope, owner, "skill:chosen"])),
      ),
    );
    expect(
      preferences.queryProject({ projectId: "p", extensionId: "disabled-owner", keyPrefix: "skill:", limit: 200 }).rows,
    ).toHaveLength(2);
    const first = preferences.queryProject({ projectId: "p", limit: 1 });
    expect(() => preferences.queryProject({ projectId: "q", limit: 1, after: first.next! })).toThrow(
      "another project preference query",
    );
  } finally {
    connection.close();
  }
});

test("preference admission measures UTF-8 JSON bytes across a canonical owner's device namespaces", () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const { preferences } = createSqliteCoreServices(connection.db);
    const owner = { scope: "device" as const, scope_id: "device-a", extension_id: "example.tools" };
    preferences.set({ ...owner, key: "webview:first" }, "é🙂");
    preferences.set({ ...owner, scope_id: "device-b", key: "webview:second" }, { zoom: 2 });
    preferences.set({ ...owner, key: "webview:null" }, null);
    preferences.set({ ...owner, key: "setting:other" }, true);
    preferences.set({ ...owner, key: "🙂:unicode" }, "value");
    preferences.set({ ...owner, extension_id: "other.owner", key: "webview:first" }, "other");
    const bytes = ["é🙂", { zoom: 2 }, null].reduce(
      (size, value) => size + Buffer.byteLength(JSON.stringify(value)),
      0,
    );
    expect(preferences.usage("example.tools", { keyPrefix: "webview:" })).toEqual({ bytes, entries: 3 });
    expect(preferences.usage("example.tools", { keyPrefix: "🙂:" })).toEqual({ bytes: 7, entries: 1 });
    expect(preferences.usage("example.tools")).toEqual({ bytes: bytes + 11, entries: 5 });
  } finally {
    connection.close();
  }
});
