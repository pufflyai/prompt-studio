import type { Arguments, Argv } from "yargs";
import { apiClient } from "@/features/api-client";

export const command = "share <id>";
export const describe = "Move a project to a Cloud team that you own";
export const builder = (yargs: Argv) =>
  yargs
    .positional("id", { type: "string", demandOption: true, describe: "Project ID" })
    .option("team", { type: "string", demandOption: true, describe: "Team account ID. See `pst teams list`" });
export const handler = async (args: Arguments<{ id: string; team: string }>) => {
  const { state } = await apiClient().account.moveProject(args.id, { teamAccountId: args.team });
  console.log(
    state === "moved"
      ? `Project ${args.id} is shared with the team.`
      : `Cloud is moving project ${args.id} to the team. You can keep working.`,
  );
};
