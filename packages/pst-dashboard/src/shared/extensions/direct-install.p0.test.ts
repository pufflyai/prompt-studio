import { expect, test } from "bun:test";
import { folderManifest } from "./direct-install";

test("dropped folders review the same scope as the runtime without opting legacy manifests into new fields", () => {
  const identity = { name: "notes", publisher: "acme", version: "1.0.0" };
  const pst = { scope: "repo" };
  const short = { ...identity, engines: { pst: "^0.6.7" }, pst };
  expect(folderManifest.parse(short).pstdio?.scope).toBe("repo");
  const legacy = { ...identity, engines: { pstdio: "^0.6.0" }, pst, pstdio: { scope: "user" } };
  expect(folderManifest.parse(legacy).pstdio?.scope).toBe("user");
  expect(folderManifest.safeParse({ ...short, pstdio: { scope: "user" } }).success).toBe(false);
});
