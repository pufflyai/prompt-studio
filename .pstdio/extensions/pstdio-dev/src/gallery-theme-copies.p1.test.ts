import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// `@pstdio/ui` may not depend on this extension, so its canvas gallery keeps copies of these themes. The test lives
// here because this package depends on `@pstdio/ui`: CI runs it when either side changes.
test("the ui canvas gallery's retro theme copies match these themes", () => {
  const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  for (const name of ["windows-98-color-theme.json", "8-bit-color-theme.json"]) {
    expect(read(`../../../../packages/ui/examples/gallery/retro-themes/${name}`)).toEqual(read(`../themes/${name}`));
  }
});
