import { expect, test } from "bun:test";
import type { RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const definitions: RecordReadModelBundle = {
  id: "definitions",
  version: 1,
  inputs: {},
  models: { definition: { kinds: ["task"], fields: { body: { type: "object", path: [] } } } },
  plans: { all: { model: "definition", fields: ["body"], orderBy: [] } },
};

for (const variant of ["unknown", "multi-model"] as const)
  test(`a parameterized candidate cannot publish an invalid ${variant} model source without preparing caller values`, async () => {
    const f = await readModelHostFixture();
    try {
      const leaf = structuredClone(definitions);
      if (variant === "multi-model") leaf.models = { ...leaf.models, unrelated: leaf.models.definition! };
      const main = structuredClone(hostTaskModel);
      main.inputs = {
        caller: { type: "string", source: "parameter" },
        statuses: {
          type: "array",
          source: {
            bundle: variant === "unknown" ? "missing" : "definitions",
            model: "definition",
            plan: "all",
            field: "body",
            limit: 500,
          },
        },
      };
      const candidate = await f.candidate([leaf, main]);
      const pending = f.records.beginReadModelInstallation([{ owner: f.owner, capture: candidate.capture }]);
      try {
        await expect(pending).rejects.toMatchObject({ code: "model_input_invalid" });
      } finally {
        await pending.then(
          (installation) => installation.close(),
          () => {},
        );
        candidate.cancel();
      }
    } finally {
      await f.close();
    }
  });
