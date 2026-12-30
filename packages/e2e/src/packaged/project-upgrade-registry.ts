import { createRegistryClient } from "pst-extensions/distribution";
import { bakedExtensionReleaseRef } from "pst-scripts/testing";

// The Dec 29 nightly predates Planner 0.53's view declarations but both advertise API 0.7.
// Recreate its project with the published Planner it could install then. The old catalog
// installer has no version argument. Keep fetching archives and native runtimes from PSX.
export const startBaselineRegistry = async (from: string) => {
  if (from !== "pstdio@0.54.0-nightly.20261229030217") return;
  const registry = bakedExtensionReleaseRef().slice("psx:".length).replace(/\/$/, "");
  const planner = await createRegistryClient(registry, 60_000).exact("pstdio.planner", "0.52.1", "0.7.0");
  let baseline = true;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname, search } = new URL(request.url);
      if (request.method !== "GET" || !pathname.startsWith("/api/")) return new Response(null, { status: 404 });
      if (baseline && pathname === "/api/pstdio/planner/versions") return Response.json({ versions: [planner] });
      return fetch(`${registry}${pathname}${search}`, { signal: request.signal });
    },
  });
  return {
    server,
    planner,
    restoreLiveCatalog() {
      baseline = false;
    },
  };
};
