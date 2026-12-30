import { parseArgs } from "node:util";
import { z } from "zod";
import { findAccountIdByEmail } from "./account-features";
import { inspectManagerAccount } from "./account-inspection";
import { type CloudAccess, connectManager, readCloudAccess } from "./database";

/** Read-only operator report of one account, named by its ID or its verified Google email. */
export const runAccountInspection = async (args: string[], databaseUrl: string, cloudAccess?: CloudAccess) => {
  const { values } = parseArgs({ args, options: { account: { type: "string" }, email: { type: "string" } } });
  if (!values.account === !values.email) throw new z.ZodError([]);
  const connection = connectManager(databaseUrl, undefined, cloudAccess);
  try {
    const accountId = values.account ?? (await findAccountIdByEmail(connection.db, values.email!));
    return await inspectManagerAccount(connection.db, accountId);
  } finally {
    await connection.close();
  }
};

/** Runs the report as a command, for the service that this process has the rules of. */
export const printAccountInspection = async () => {
  try {
    console.log(
      JSON.stringify(
        await runAccountInspection(
          process.argv.slice(2),
          process.env.DATABASE_URL ?? "",
          readCloudAccess(process.env.CLOUD_ACCESS),
        ),
        null,
        2,
      ),
    );
  } catch (error) {
    let message = error instanceof Error ? error.message : "Inspection failed";
    if (error instanceof z.ZodError) message = "Usage: account-inspection (--account <account id> | --email <email>)";
    console.error(message);
    process.exitCode = 1;
  }
};
