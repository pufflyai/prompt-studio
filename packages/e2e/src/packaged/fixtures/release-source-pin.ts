// The marker makes this a real packaged runtime even though this fixture omits the large dashboard.

import {
  loadExtensionCatalog,
  packagedExtensionCatalog,
} from "../../../../pstdio-api/src/features/extensions/extension-catalog";
import { prepareReleaseExtensionSource } from "../../../../pstdio-api/src/features/extensions/extension-source-checkout";

import marker from "./release-source-pin.txt" with { type: "file" };

if (!(await Bun.file(marker).exists())) throw new Error("Missing packaged fixture");
if (process.argv[2] === "catalog") {
  await loadExtensionCatalog({ signedFetch: async () => new Response(null, { status: 503 }) });
} else {
  const entry = packagedExtensionCatalog.extensions.find((item) => item.installName === "canvas")!;
  const prepared = await prepareReleaseExtensionSource(entry.origin, process.argv[3]!, process.argv[2]!);
  console.log(await Bun.file(prepared.path + "/source.txt").text());
}
