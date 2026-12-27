import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { resolvePstHome } from "pst-paths";

// Empty installation directories survive a successful cleanup. Any other
// entry warrants the original recovery pass, including completed receipts.
// Recovery re-reads durable state before deciding what can be settled.
export const recoverPreparedInstalls = async (disposing = false) => {
  const root = join(resolvePstHome(), "cache", "extension-installations");
  if (!existsSync(root)) return;
  const entries = readdirSync(root);
  if (!entries.length) return;
  if (entries.length === 1 && entries[0] === "completed" && !readdirSync(join(root, "completed")).length) return;
  const transactions = await import("./extension-install-transaction");
  await transactions.recoverPreparedInstalls(disposing);
};
