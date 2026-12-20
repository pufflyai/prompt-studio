import type { Json, JsonObject } from "../core/types";
import type { ItemCodec } from "./relation-keys";
import type { CompiledModel, ModelParameter, ModelPlan, ModelPredicate } from "./types";

export interface ModelRelation {
  model: string;
  on: readonly { sourceField: string; targetField: string; op?: "eq" | "contains" | "containedBy" }[];
}
export interface ModelRowIdentity {
  id: string;
  kind: string;
}
export interface ModelSource extends ModelRowIdentity {
  val: string | JsonObject;
  vdel: number;
}
export type ModelSourceRead = (id: string) => ModelSource | null;
export interface CompiledRelation {
  target: CompiledModel;
  sourceField: string;
  targetField: string;
  membership?: "contains" | "containedBy";
  canonical?: { prefix: string; kind: string; codec: ItemCodec };
}
export type ModelRelatedTest = (
  predicate: Extract<ModelPredicate, { relation: string }>,
  resolve: (field: string) => Json | undefined,
) => boolean;
export interface ModelSelectionSource {
  model: CompiledModel;
  plan: ModelPlan;
  args: JsonObject;
}
export type ModelSelectionResolver = (
  token: Json,
  model: CompiledModel,
  parameter: Extract<ModelParameter, { type: "selection" }>,
) => ModelSelectionSource;
