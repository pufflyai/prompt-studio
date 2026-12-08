import { apiError, createResultsClient, type ResultsContext } from "../download-artifact-by-id/results.mts";
import { request, type TransferOptions } from "../download-artifact-by-id/transfer.mts";

interface RestInventoryContext {
  apiUrl: string;
  repository: string;
  runId: string;
  token: string;
}

interface InventoryOptions extends TransferOptions {
  runAttempt?: string;
  rest?: RestInventoryContext;
}

interface RestArtifact {
  id: number;
  name: string;
  digest?: string;
  expired: boolean;
  workflow_run?: { id: number };
}

const restArtifactIdentity = (artifact: RestArtifact, runId: string) => {
  const { id, name, digest, expired, workflow_run } = artifact;
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    String(workflow_run?.id) !== runId ||
    typeof expired !== "boolean" ||
    typeof digest !== "string" ||
    !/^sha256:[a-f0-9]{64}$/.test(digest)
  )
    throw new Error(`REST returned an unexpected identity for artifact ${name}`);
  return { id, name, digest, expired };
};

const listRestArtifactInventory = async (options: TransferOptions, rest: RestInventoryContext, names: string[]) => {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${rest.token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const url = new URL(
    `${rest.apiUrl.replace(/\/$/, "")}/repos/${rest.repository}/actions/runs/${rest.runId}/artifacts`,
  );
  const pageSize = 100;
  const artifacts: Array<{ id: number; name: string; digest: string; expired: boolean }> = [];
  url.searchParams.set("per_page", String(pageSize));
  for (const name of new Set(names)) {
    url.searchParams.set("name", name);
    for (let page = 1; ; page++) {
      url.searchParams.set("page", String(page));
      const response = await request(options, url.toString(), { headers, redirect: "error" });
      if (!response.ok) throw new Error(`Cannot list artifact ${name}: ${await apiError(response)}`);
      const { artifacts: listed } = (await response.json()) as { artifacts: RestArtifact[] };
      for (const artifact of listed) {
        if (artifact.name === name) artifacts.push(restArtifactIdentity(artifact, rest.runId));
      }
      if (listed.length < pageSize) break;
    }
  }
  return [{ artifacts }];
};

export const listArtifactInventory = async (
  options: InventoryOptions,
  results: ResultsContext | undefined,
  names: string[],
) => {
  // Jobs on a rerun may use current and earlier producers within the same public run.
  if (Number(options.runAttempt) > 1) {
    const { rest } = options;
    if (!rest?.repository || !rest.runId || !rest.token)
      throw new Error(
        "The current repository, workflow run, and GitHub token are required to inventory rerun artifacts",
      );
    return listRestArtifactInventory(options, rest, names);
  }
  if (!results) throw new Error("Actions Results is unavailable on this runner");
  const client = createResultsClient(options, results);
  const required = new Set(names);
  const listed = (await client.list()).filter((artifact) => required.has(artifact.name));
  const artifacts = await Promise.all(
    listed.map(async (artifact) => {
      const id = Number(artifact.id);
      if (!/^[1-9]\d*$/.test(artifact.id) || !Number.isSafeInteger(id))
        throw new Error(`Invalid artifact ID for ${artifact.name}`);
      // Results doesn't list an expiration timestamp. Check that storage still serves the archive.
      const url = await client.signedUrl(artifact);
      const response = await request(options, url, { headers: { Range: "bytes=0-0" } });
      const expired = response.status === 404 || response.status === 410;
      if (!expired && !response.ok)
        throw new Error(`Cannot verify artifact ${artifact.name}: ${await apiError(response)}`);
      await response.body?.cancel();
      return { id, name: artifact.name, digest: artifact.digest ?? "", expired };
    }),
  );
  // Keep the same shape as the paginated inventory used for previous runs.
  return [{ artifacts }];
};
