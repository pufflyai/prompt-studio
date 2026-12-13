import { join } from "node:path";
import { openStore } from "../store/store";
import { ReadModelEngine } from "./engine";
import { membershipDefinition } from "./membership.fixture";
import { ModelValueIO } from "./value-file-io";

/** Ordinary process loss after committed posting preparation, before a current head exists. */
if (import.meta.main) {
  const home = process.argv[2];
  if (!home) throw new Error("An owned fixture home is required");
  const store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
  const engine = new ReadModelEngine({ store, owner: "planner", bundles: [], valueRoot: join(home, "values") });
  engine.setBundles([engine.validateDefinition(membershipDefinition)]);
  const prepared = await engine.prepare({ bundle: "navigation" });
  let staged = false;
  const metadata = engine.storage.profiles.membership.state;
  const write = metadata.write.bind(metadata);
  metadata.write = (...args) => {
    write(...args);
    staged = true;
  };
  const publish = ModelValueIO.prototype.publish;
  ModelValueIO.prototype.publish = async function (...args) {
    if (staged) {
      console.info("posting prepared; current head not published");
      process.exit(0);
    }
    return publish.apply(this, args);
  };
  await engine.select({ binding: prepared.binding, plan: "dependencies", args: { refs: ["old"] } });
  throw new Error("The controlled posting-before-head boundary was not reached");
}
