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
    expect(() =>
      preferences.query({ ...namespace, extension_id: "example.other", limit: 2, after: first.next! }),
    ).toThrow("another preference namespace");
    expect(() => preferences.query({ ...namespace, limit: 201 })).toThrow("page");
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
    preferences.set({ ...owner, extension_id: "other.owner", key: "webview:first" }, "other");
    const bytes = ["é🙂", { zoom: 2 }, null].reduce(
      (size, value) => size + Buffer.byteLength(JSON.stringify(value)),
      0,
    );
    expect(preferences.usage("example.tools", { keyPrefix: "webview:" })).toEqual({ bytes, entries: 3 });
    expect(preferences.usage("example.tools")).toEqual({ bytes: bytes + 4, entries: 4 });
  } finally {
    connection.close();
  }
});
