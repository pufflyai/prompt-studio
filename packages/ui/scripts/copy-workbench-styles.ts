import { cp } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const styles = Bun.resolveSync("@pstdio/ui-core/styles.css", import.meta.dir);
const dist = resolve(import.meta.dir, "../dist");

await Promise.all([
  cp(styles, join(dist, "workbench.css")),
  cp(join(dirname(styles), "styles.d.css.ts"), join(dist, "workbench.d.css.ts")),
  cp(join(dirname(styles), "fonts"), join(dist, "fonts"), { recursive: true }),
]);
