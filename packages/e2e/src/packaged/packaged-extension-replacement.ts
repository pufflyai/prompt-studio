import type { InstallTarget } from "pstdio-api-contracts";
import { type RuntimeDescriptor, runtimeAuthorization } from "./packaged-serve-helpers";

export const reviewExtensionReplacement = async (
  host: RuntimeDescriptor,
  projectId: string,
  id: string,
  installName: string,
) => {
  const response = await fetch(`${host.origin}/v1/projects/${projectId}/extensions/install-target`, {
    method: "POST",
    headers: { ...runtimeAuthorization(host), "content-type": "application/json" },
    body: JSON.stringify({ id, scope: "user", installName }),
  });
  if (!response.ok) throw new Error(`Cannot inspect ${id}: ${await response.text()}`);
  const { existing } = (await response.json()) as InstallTarget;
  if (existing?.id !== id) throw new Error(`Expected to replace or switch from ${id}.`);
  return ["--name", installName, "--force", "--expected-target", existing.expectedTarget];
};
