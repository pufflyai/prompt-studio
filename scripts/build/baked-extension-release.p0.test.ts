import { expect, test } from "bun:test";
import { bakedExtensionReleaseRef } from "./baked-extension-release";
test("uses PSX for distributed hosts and accepts an explicit registry", () => {
  expect(bakedExtensionReleaseRef("")).toBe("psx:https://base.prompt.studio/psx");
  expect(bakedExtensionReleaseRef("psx:https://registry.example.test")).toBe("psx:https://registry.example.test");
});
test.each(["psx:http://example.com", "psx:https://user:token@example.com", "main"])("rejects an invalid baked registry source: %s", ref => {
  expect(() => bakedExtensionReleaseRef(ref)).toThrow();
});
