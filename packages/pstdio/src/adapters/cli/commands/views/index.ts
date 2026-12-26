import { collectPages, createClient } from "@pstdio/sdk/client";
import type { Argv } from "yargs";
import { resolveApiUrl } from "@/features/api-url";
import { findProjectRoot, readConfig } from "@/features/config/config";
import { defineCommandGroup } from "../../command-group";
import { buildViewInput, type ViewFlags } from "./view-input";

interface Args extends ViewFlags {
  "project-id"?: string;
  board?: string;
  id?: string;
  ids?: string;
  orphaned?: boolean;
  "copy-from"?: string;
}
const project = (args: Args) => {
  if (args["project-id"]) return args["project-id"];
  const root = findProjectRoot(process.cwd());
  const config = root ? readConfig(root) : null;
  if (!config) throw new Error("No .pstdio/config.json found. Pass --project-id.");
  return config.project_id;
};
const base = (yargs: Argv) => yargs.option("project-id", { type: "string" });
const board = (yargs: Argv) => base(yargs).option("board", { type: "string", demandOption: true });
const id = (yargs: Argv) => base(yargs).option("id", { type: "string", demandOption: true });
const edit = (yargs: Argv) =>
  yargs
    .option("title", { type: "string" })
    .option("filter", { type: "array", string: true, describe: '"<field> <condition> [value]", repeat to add rules' })
    .option("filter-json", { type: "string", describe: "A full filter group as JSON" })
    .option("sort", { type: "array", string: true, describe: "One <field>:asc|desc, or none" })
    .option("show", { type: "string", describe: "Card properties, or visible table columns in order" })
    .option("mode", { type: "string", choices: ["board", "list"] })
    .option("columns", { type: "string" })
    .option("rows", { type: "string" })
    .option("group", { type: "string", describe: "Table or resource list grouping field, or none" })
    .option("subgroup", {
      type: "string",
      describe: "Resource list sub-grouping fields in order, comma-separated, or none",
    })
    .option("children", { type: "string", choices: ["nested", "hidden"], describe: "Resource list child visibility" })
    .option("row-numbers", { type: "string", choices: ["show", "hide"] })
    .option("wrap-rows", { type: "string", choices: ["on", "off"] })
    .option("stats", { type: "string", choices: ["on", "off"] });
const run =
  (fn: (api: ReturnType<typeof createClient>["views"], projectId: string, args: Args) => Promise<unknown>) =>
  async (raw: unknown) => {
    const args = raw as Args;
    console.log(
      JSON.stringify(await fn(createClient({ baseUrl: resolveApiUrl() }).views, project(args), args), null, 2),
    );
  };
export const { command, describe, subcommands, builder, handler } = defineCommandGroup(
  { name: "views", describe: "Manage shared project board and data table views" },
  {
    command: "boards",
    describe: "List boards and data tables with their fields and filter conditions",
    builder: base,
    handler: run((api, p) => collectPages((page) => api.queryBoards(p, page))),
  },
  {
    command: "list",
    describe: "List board views or orphaned views",
    builder: (y) => base(y).option("board", { type: "string" }).option("orphaned", { type: "boolean" }),
    handler: run(async (api, p, a) => {
      if (Boolean(a.board) === Boolean(a.orphaned)) throw new Error("Choose --board or --orphaned");
      if (a.orphaned) return collectPages((page) => api.queryOrphaned(p, page));
      let defaultViewId: string | undefined;
      const views = await collectPages(async (page) => {
        const result = await api.query(p, a.board!, page);
        defaultViewId ??= result.defaultViewId;
        return result;
      });
      return { views, defaultViewId };
    }),
  },
  {
    command: "create",
    describe: "Create or duplicate a shared view",
    builder: (y) =>
      edit(board(y)).option("title", { type: "string", demandOption: true }).option("copy-from", { type: "string" }),
    handler: run(async (api, p, a) => {
      const board = await api.board(p, a.board!);
      return api.create(p, a.board!, { ...buildViewInput(a, board), title: a.title!, copyFrom: a["copy-from"] });
    }),
  },
  {
    command: "update",
    describe: "Update a saved view",
    builder: (y) => edit(id(y)),
    handler: run(async (api, p, a) => {
      const view = await api.get(p, a.id!);
      const board = await api.board(p, view.boardId);
      return api.update(p, a.id!, buildViewInput(a, board));
    }),
  },
  {
    command: "delete",
    describe: "Delete a saved view",
    builder: id,
    handler: run((api, p, a) => api.delete(p, a.id!)),
  },
  {
    command: "reorder",
    describe: "Order saved views",
    builder: (y) => board(y).option("ids", { type: "string", demandOption: true }),
    handler: run((api, p, a) => api.reorder(p, a.board!, a.ids!.split(",").filter(Boolean))),
  },
  {
    command: "set-default",
    describe: "Set the project board default",
    builder: (y) => board(id(y)),
    handler: run((api, p, a) => api.setDefault(p, a.board!, a.id === "none" ? null : a.id!)),
  },
);
