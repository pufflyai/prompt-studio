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

test("uses a registry selected by the stable source and leaves a nightly on its Git revision", () => {
  const origin = "https://base.prompt.studio/psx";
  expect(bakedExtensionReleaseRef("pstdio@1.2.4", "", "stable", origin)).toBe(`psx:${origin}`);
  const nightly = "a".repeat(40);
  expect(bakedExtensionReleaseRef(nightly, "", "nightly", origin)).toBe(nightly);
  expect(bakedExtensionReleaseRef("pstdio@1.2.1", "", "stable")).toBe(`psx:${origin}`);
  expect(bakedExtensionReleaseRef("pstdio@1.2.1", "", "stable", "")).toBe("pstdio@1.2.1");
  expect(bakedExtensionReleaseRef(nightly, "", "nightly")).toBe(nightly);
  expect(bakedExtensionReleaseRef(nightly, "", "development")).toBe(nightly);
});
