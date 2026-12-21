import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { runBunScenario } from "../../../test-utils/run-bun-scenario";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import type { PeerTask } from "./project-owner.fixture";

export const peer = async (root: string, task: PeerTask) => {
  const result = join(root, `${crypto.randomUUID()}.json`);
  await runBunScenario(join(import.meta.dir, "project-owner.scenario.ts"), [root, result, JSON.stringify(task)]);
  return Bun.file(result).json();
};

export const testProjectOwner = (title: string, run: (host: EndpointApp, root: string) => Promise<void>) =>
  testProjectHome(
    title,
    async ({ open, root }) => {
      const host = await open();
      try {
        await host.startupSettled;
        await run(host, await realpath(root));
      } finally {
        await host.close();
      }
    },
    30000,
  );
