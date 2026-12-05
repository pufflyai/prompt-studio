import { expect, test } from "bun:test";
import { resolveFileIconName } from "./icons";

test("the icon theme prefers exact names, then the longest matching extension", () => {
  const theme = {
    files: { "package.json": "package" },
    extensions: { json: "braces", "d.ts": "declaration", ts: "typescript" },
    folder: "openFolder",
  };
  expect(resolveFileIconName(theme, "src/PACKAGE.JSON")).toBe("package");
  expect(resolveFileIconName(theme, "src\\index.d.ts")).toBe("declaration");
  expect(resolveFileIconName(theme, "src/index.ts")).toBe("typescript");
  expect(resolveFileIconName(theme, "src", true)).toBe("openFolder");
  expect(resolveFileIconName(theme, "src/constructor")).toBe("file");
});
