import { expect, test } from "bun:test";
import { selectRelease } from "./core-version";

test("Home uses the matching host release and never describes a different stable build", () => {
  const latest = { version: "1.2.0", notes: ["One", "Two"] };
  expect(selectRelease("1.2.0", latest)).toEqual(latest);
  expect(selectRelease("dev", latest)).toEqual(latest);
  expect(selectRelease("1.1.0", latest)).toBeUndefined();
  expect(selectRelease("1.3.0", latest)).toBeUndefined();
});
