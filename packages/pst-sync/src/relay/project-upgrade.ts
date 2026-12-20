import { cutoverResultSchema, recordsSyncProtocolVersion, syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import type { DocumentRelay } from "./document-sync-types";
import { fetchWithBackoff, serviceUrl } from "./http";
import { fetchWithInactivity } from "./inactivity-response";

export class ProjectUpgradedError extends Error {
  constructor() {
    super(
      "This project was upgraded on another device. Update Prompt Studio to keep syncing. Your changes on this device are kept.",
    );
  }
}

/** Only an explicit v2 upgrade may freeze v1. Ordinary discovery and reconnects never issue this request. */
export const cutoverProject = async (input: {
  origin: string;
  projectId: string;
  token(): Promise<string>;
  signal: AbortSignal;
}) => {
  const url = serviceUrl(input.origin, syncPath({ kind: "cutover", projectId: input.projectId }));
  const response = await fetchWithBackoff(
    async () =>
      fetchWithInactivity(
        url,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${await input.token()}`,
            [syncProtocolHeader]: String(recordsSyncProtocolVersion),
          },
        },
        { signal: input.signal, inactivityMs: 30000 },
      ),
    input.signal,
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Project cutover failed (${response.status})`);
  }
  return cutoverResultSchema.parse(await response.json());
};

/** Finish the download after a racing final v1 write. Never acknowledge or retry refused uploads. */
export const createBridgeDownload = (relay: DocumentRelay, run: (upgraded: boolean) => Promise<void>) => {
  let upgraded = false;
  return {
    upgraded: () => upgraded || !!relay.bridge?.upgraded(),
    async synchronize() {
      try {
        upgraded ||= !!relay.bridge?.upgraded();
        await run(upgraded);
      } catch (error) {
        if (upgraded || !(error instanceof ProjectUpgradedError)) throw error;
        upgraded = true;
        await run(true);
      }
    },
  };
};
