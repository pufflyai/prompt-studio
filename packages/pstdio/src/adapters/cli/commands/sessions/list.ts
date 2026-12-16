import type { Arguments, Argv } from "yargs";
import { resolveApiUrl } from "@/features/api-url";
import { findProjectRoot, readConfig } from "@/features/config/config";
import { listSessions as defaultListSessions } from "@/features/sessions/api/list-sessions";

export const command = "list";
export const describe = "List sessions for the current project";

export const builder = (yargs: Argv) =>
  yargs
    .option("project-id", { type: "string", describe: "Project ID" })
    .option("status", { type: "string", describe: "Filter by status" })
    .option("agent", { type: "string", describe: "Filter by agent" })
    .option("workspace-id", { type: "string", describe: "Filter by workspace ID or shorthand" })
    .option("created-from", { type: "string", describe: "Filter by created from" })
    .option("created-to", { type: "string", describe: "Filter by created to" })
    .option("updated-from", { type: "string", describe: "Filter by updated from" })
    .option("anchor-type", { type: "string", describe: "Filter by anchor type" })
    .option("anchor-id", { type: "string", describe: "Filter by anchor id" })
    .option("archived", { type: "boolean", describe: "Include archived sessions" })
    .option("json", { type: "boolean", default: false, describe: "Print full sessions as JSON" });

export type ListArgs = {
  "project-id"?: string;
  status?: string;
  agent?: string;
  "workspace-id"?: string;
  "created-from"?: string;
  "created-to"?: string;
  "updated-from"?: string;
  "anchor-type"?: string;
  "anchor-id"?: string;
  archived?: boolean;
  json?: boolean;
};

type Deps = {
  cwd: () => string;
  findProjectRoot: typeof findProjectRoot;
  readConfig: typeof readConfig;
  listSessions: typeof defaultListSessions;
  log: (msg: string) => void;
};

const defaultDeps: Deps = {
  cwd: () => process.cwd(),
  findProjectRoot,
  readConfig,
  listSessions: defaultListSessions,
  log: console.log,
};

export const createHandler =
  (deps: Deps = defaultDeps) =>
  async (argv: Arguments<ListArgs>) => {
    const hasAnchor = argv["anchor-type"] !== undefined || argv["anchor-id"] !== undefined;
    if (hasAnchor && (!argv["anchor-type"]?.trim() || !argv["anchor-id"]?.trim()))
      throw new Error("Provide both --anchor-type and --anchor-id.");

    let projectId = argv["project-id"];

    if (!projectId) {
      const root = deps.findProjectRoot(deps.cwd());
      if (!root) throw new Error("Not inside a pstdio project. Run 'pstdio projects create' first.");
      const config = deps.readConfig(root);
      if (!config) throw new Error("Not inside a pstdio project. Run 'pstdio projects create' first.");
      projectId = config.project_id;
    }

    const sessions = await deps.listSessions(resolveApiUrl(), projectId, {
      details: argv.json,
      status: argv.status,
      agent: argv.agent,
      workspaceId: argv["workspace-id"],
      createdFrom: argv["created-from"],
      createdTo: argv["created-to"],
      updatedFrom: argv["updated-from"],
      anchorType: argv["anchor-type"],
      anchorId: argv["anchor-id"],
      archived: argv.archived,
    });

    if (argv.json) {
      deps.log(JSON.stringify(sessions, null, 2));
      return;
    }

    if (sessions.length === 0) {
      deps.log("No sessions found.");
      return;
    }

    const header = "ID           Status           Agent          Started";
    const rows = sessions.map(
      (s) =>
        `${s.id.slice(0, 12).padEnd(13)}${(s.status ?? "").padEnd(17)}${(s.agent ?? "-").padEnd(15)}${s.createdAt}`,
    );

    deps.log([header, ...rows].join("\n"));
  };

export const handler = createHandler();
