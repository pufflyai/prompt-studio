import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import { hydrateModelPage, ModelRowValueUnavailable } from "./hydration";
import type { ModelQuery } from "./query";
import type { ModelStorage } from "./storage";
import type { CompiledModel, ModelPlan } from "./types";

export interface ModelProjectRequest {
  selection: string;
  fields?: readonly string[];
  limit?: number;
  offset?: number;
  after?: string;
}
/** A host source snapshot may keep the exact selected versions beyond this checked delivery. */
export const projectModelPage = async (input: {
  query: ModelQuery;
  storage: ModelStorage;
  model: CompiledModel;
  plan: ModelPlan;
  args: JsonObject;
  request: ModelProjectRequest;
  after?: readonly SQLQueryBindings[];
  at: string;
  signal?: AbortSignal;
  check(): void;
  observe(): string | undefined;
  cursor(keys: SQLQueryBindings[]): string;
}) => {
  const { storage, model } = input;
  const page = input.query.page(model, input.plan, input.args, { ...input.request, after: input.after });
  let values: Awaited<ReturnType<typeof hydrateModelPage>> | undefined;
  try {
    if (page.values?.length) values = await hydrateModelPage(storage.values, model, page, input.signal);
    input.check();
    return {
      page: {
        rows: page.rows,
        at: input.at,
        observed: input.observe(),
        ...(page.after ? { after: input.cursor(page.after) } : {}),
      },
      close: () => values?.close(),
    };
  } catch (error) {
    values?.close();
    if (error instanceof ModelRowValueUnavailable) storage.retryValues(model, error.item);
    throw error;
  }
};
