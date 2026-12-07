import { expect, test } from "bun:test";
import { bakedExtensionReleaseRef } from "./baked-extension-release";

test("keeps the bundled source separate from an explicit runtime registry", () => {
  const bundled = "pstdio@1.2.3";
  expect(bakedExtensionReleaseRef(bundled, "")).toBe(bundled);
  expect(bakedExtensionReleaseRef(bundled, "psx:https://base.prompt.studio/psx")).toBe(
    "psx:https://base.prompt.studio/psx",
  );
});

test.each(["psx:http://example.com", "psx:https://user:token@example.com", "main"])(
  "rejects an invalid baked registry source",
  (ref) => {
    expect(() => bakedExtensionReleaseRef("pstdio@1.2.3", ref)).toThrow();
  },
);
