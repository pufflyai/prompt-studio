import type { ModelPage } from "./query";
import type { CompiledModel } from "./types";
import { ModelValueUnavailable } from "./value-file-io";
import type { ModelLeasedValue, ModelValueStore } from "./value-store";
import { modelHash, typedModelValue } from "./values";

export class ModelRowValueUnavailable extends ModelValueUnavailable {
  constructor(
    readonly item: string,
    cause: ModelValueUnavailable,
  ) {
    super(cause);
  }
}
const selectedValueFailure = (item: string, error: unknown): never => {
  if (error instanceof ModelValueUnavailable) throw new ModelRowValueUnavailable(item, error);
  throw error;
};

/** Reserve every exact selected version synchronously before hydration can yield to another mutation. */
export const hydrateModelPage = async (
  values: ModelValueStore,
  model: CompiledModel,
  page: ModelPage,
  signal?: AbortSignal,
) => {
  const held: ModelLeasedValue[] = [];
  const pending: Promise<void>[] = [];
  const close = () => {
    for (const lease of held) lease.close();
  };
  const rows = new Map(page.rows.map((row) => [row.id, row]));
  try {
    for (const request of page.values ?? []) {
      const references = (() => {
        try {
          return values.references(
            model,
            request.item,
            request.fields.map((field) => field.field),
          );
        } catch (error) {
          return selectedValueFailure(request.item, error);
        }
      })();
      for (const { field, ref } of references) {
        const expected = request.fields.find((entry) => entry.field === field)!;
        pending.push(
          values
            .lease(ref, signal)
            .then((lease) => {
              held.push(lease);
              const value = typedModelValue(lease.value, model.definition.fields[field].type);
              if (value === undefined || value === null || modelHash(value) !== expected.hash)
                throw new ModelValueUnavailable(new Error("Selected value does not match its checked metadata"));
              rows.get(request.item)!.fields[field] = value;
            })
            .catch((error) => selectedValueFailure(request.item, error)),
        );
      }
    }
    const results = await Promise.allSettled(pending);
    const failure = results.find((result) => result.status === "rejected");
    if (failure?.status === "rejected") throw failure.reason;
    signal?.throwIfAborted();
    return { close };
  } catch (error) {
    await Promise.allSettled(pending);
    close();
    throw error;
  }
};
