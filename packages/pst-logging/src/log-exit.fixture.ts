import { rotatingDestination } from "./retention";

const sync = process.argv[3] === "sync";
const destination = rotatingDestination(process.argv[2]!, sync);
destination.write('{"event":"cli.command.completed"}\n');
if (sync) process.exit(0);
