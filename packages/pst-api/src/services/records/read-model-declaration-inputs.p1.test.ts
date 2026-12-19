import { expect, test } from "bun:test";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

for (const variant of ["undeclared", "wrong-type"] as const) {
  test(`candidate layout admission rejects ${variant} enum option inputs before preparing a request`, async () => {
    const f = await readModelHostFixture({ admitInitial: false });
    try {
      const definition = structuredClone(hostTaskModel);
      const recipe = definition.models.task.fields.group.derive;
      if (recipe?.kind !== "enum") throw new Error("The owning fixture needs its actual enum recipe");
      recipe.optionsParameter = variant === "undeclared" ? "statuses-typo" : "flag";
      if (variant === "wrong-type")
        definition.inputs = { ...definition.inputs, flag: { type: "boolean", source: "parameter" } };
      const source = await f.candidate([definition]);
      const admitted = f.records.beginReadModelInstallation([{ owner: f.owner, capture: source.capture }]);
      try {
        await expect(admitted).rejects.toMatchObject({ code: "model_input_invalid" });
      } finally {
        // A missing rejection must still close the actual resolved resource and its file/Store leases.
        await (await admitted.catch(() => undefined))?.close();
        source.cancel();
      }
    } finally {
      await f.close();
    }
  });
}
