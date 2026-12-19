import { readFileSync, writeFileSync } from "node:fs";
import { cliPlatforms } from "./cli-platforms";

const PKG_PATH = "./packages/pstdio/package.json";

const pkg = JSON.parse(readFileSync(PKG_PATH, "utf8"));
const { version } = pkg;

let changed = false;

for (const { name } of cliPlatforms) {
  if (pkg.optionalDependencies[name] !== version) {
    pkg.optionalDependencies[name] = version;
    changed = true;
  }
}

if (changed) {
  writeFileSync(PKG_PATH, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`Synced optionalDependencies to ${version}`);
} else {
  console.log(`optionalDependencies already at ${version}`);
}
