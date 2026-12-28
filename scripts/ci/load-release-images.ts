import { productionServiceNames, requireProductionBuild } from "./production-artifacts";
import { assertProductionPayload } from "./production-payload";
import { loadServiceImage } from "./service-image";

export const loadReleaseImages = async (version?: string) => {
  const candidate = await Bun.file("production-candidate.json").json();
  const images: Record<string, string> = {};
  for (const service of productionServiceNames) {
    const path = `service-images/${service}.tar`;
    const identity = await Bun.file(`service-images/${service}-identity.json`).json();
    requireProductionBuild(identity, candidate);
    await assertProductionPayload({ ...identity, payloadName: path });
    const image = loadServiceImage(service, path);
    if (version && image.tag !== `ghcr.io/${process.env.GITHUB_REPOSITORY}/${service}:${version}`)
      throw new Error(`Unexpected release tag for ${service}`);
    images[service === "account-manager" ? "manager" : service] = image.digest;
    if (!version && service === "relay")
      await Bun.write("production-build-identity.json", JSON.stringify({ ...identity, payloadName: path }));
  }
  return { images, candidate };
};

if (import.meta.main) {
  if (!process.env.VERSION) throw new Error("Missing release version");
  await loadReleaseImages(process.env.VERSION);
}
