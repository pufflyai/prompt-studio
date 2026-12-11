declare const FIXTURE_EXPECTED_COMMIT: string;

// The marker makes this a real packaged runtime even though this fixture omits the large dashboard.

import { loadExtensionCatalog, packagedExtensionCatalog } from "./extension-catalog";
import { prepareReleaseExtensionSource } from "./extension-source-checkout";

import marker from "./release-source-pin.txt" with { type: "file" };

if (!(await Bun.file(marker).exists())) throw new Error("Missing packaged fixture");
if (process.argv[2] === "catalog") {
  await loadExtensionCatalog({ signedFetch: async () => new Response(null, { status: 503 }) });
} else {
  const entry = packagedExtensionCatalog.extensions.find((item) => item.installName === "canvas")!;
  if (entry.origin.kind !== "git") throw new Error("Expected a Git fixture origin");
  const prepared = await prepareReleaseExtensionSource(
    { ...entry.origin, ref: FIXTURE_EXPECTED_COMMIT },
    process.argv[3]!,
    process.argv[2]!,
  );
  console.log(await Bun.file(prepared.path + "/source.txt").text());
}
