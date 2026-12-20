import { acquireFolderLease } from "./folder-lease";

const release = acquireFolderLease(process.argv[2]!);
if (!release) throw new Error("Folder already owned");
process.once("SIGTERM", () => {
  release();
  process.exit(0);
});
console.log("owned");
setInterval(() => {}, 1000);
