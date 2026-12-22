import type { StorageExpression } from "pst-sync-contracts";
import type { Json, JsonObject } from "../core/types";
import type { ProfileWitness } from "./profile-layout";
import type { CompiledRelation, ModelRelatedTest, ModelRelation, ModelRowIdentity } from "./relation-types";
import type { ReadModelClock } from "./storage-state";

export type ModelValueType = "string" | "number" | "boolean" | "array" | "object";
export type ModelLookup = { relation: string; field: string };
export type ReadModelLookup = (lookup: ModelLookup) => Json | undefined;
export interface ModelField {
  lookup?: ModelLookup;
  type: ModelValueType;
  role?: "key" | "projection";
  path?: readonly string[];
  derive?:
    | { kind: "string" }
    | { kind: "timestamp" }
    | { kind: "stringList"; trim?: boolean; exclude?: readonly string[] }
    /** Members are JSON strings [property] and [property, option] for indexed lookups. */
    | { kind: "selections"; selectionPath: readonly string[]; mode?: "members" }
    | { kind: "markdownTitle"; fallbackPath: readonly string[]; empty: string }
    | { kind: "date"; field: string; viewerParameter: string; part: "day" | "text" | "timestamp" }
    | { kind: "expression"; expression: StorageExpression }
    | { kind: "itemKey"; prefix: string; codec: "utf16hex-v1" | "project-collection-v1" }
    | { kind: "condition"; cases: readonly { when: ModelPredicate; value: Json }[]; otherwise: Json }
    | { kind: "enum"; field: string; optionsParameter: string; mode: "group" | "rank" };
}
export type ModelInput = Json | { parameter: string };
export type ModelPredicate =
  | { all: readonly ModelPredicate[] }
  | { any: readonly ModelPredicate[] }
  | { not: ModelPredicate }
  | { test: StorageExpression }
  | { relation: string; where?: ModelPredicate; selectionParameter?: string }
  | {
      field: string;
      op: "eq" | "ne" | "gt" | "gte" | "lt" | "lte" | "in" | "notIn" | "overlaps" | "containsAll";
      value: ModelInput;
    }
  | { field: string; op: "missing" | "empty" | "notEmpty" };

export interface ModelOrder {
  field: string;
  direction: "asc" | "desc";
  localeParameter?: string;
}
export interface ModelSummaryDefinition {
  groupBy?: readonly string[];
  metrics?: Readonly<Record<string, { operation: "sum" | "min" | "max"; field: string; when?: ModelPredicate }>>;
  fingerprint?: readonly string[];
}
export type ModelParameter =
  | { type: "string" | "number" | "boolean"; optional?: boolean; nullable?: boolean }
  | { type: "strings"; optional?: boolean }
  | { type: "selection"; model: string; plans: readonly string[]; optional?: boolean };
export interface ModelPlan {
  model: string;
  parameters?: Readonly<Record<string, ModelParameter>>;
  fields: readonly string[];
  where?: ModelPredicate;
  orderBy: readonly ModelOrder[];
  summaries?: Readonly<Record<string, ModelSummaryDefinition>>;
}
export interface ModelDefinition {
  relations?: Readonly<Record<string, ModelRelation>>;
  kinds: readonly string[];
  fields: Readonly<Record<string, ModelField>>;
}
export interface ModelInputDefinition {
  type: ModelValueType;
  source:
    | "parameter"
    | { setting: string }
    | { bundle?: string; model: string; plan?: string; field: string; limit: number };
  optional?: boolean;
}
export interface ModelBundle {
  id: string;
  version: number;
  inputs?: Readonly<Record<string, ModelInputDefinition>>;
  models: Readonly<Record<string, ModelDefinition>>;
  plans: Readonly<Record<string, ModelPlan>>;
}

export interface CompiledModel {
  id: string;
  name: string;
  definition: ModelDefinition;
  fields: readonly string[];
  context?: string;
  relationBase?: string;
  relations?: Readonly<Record<string, CompiledRelation>>;
  paired?: ReadonlySet<string>;
  extract(
    value: JsonObject,
    fields?: readonly string[],
    identity?: ModelRowIdentity,
    related?: ModelRelatedTest,
    lookup?: ReadModelLookup,
  ): JsonObject;
  parameters?: JsonObject;
  dependencies?: ReadonlyMap<string, ReadonlySet<string>>;
  deferred?: ReadonlySet<string>;
  members?: readonly string[];
}
export interface CompiledBundle {
  id: string;
  owner: string;
  fingerprint: string;
  definition: ModelBundle;
  models: Readonly<Record<string, CompiledModel>>;
  parameters: JsonObject;
}
export interface ModelReadVersion {
  profiles?: readonly ProfileWitness[];
  clock: ReadModelClock;
  bundle: string;
  stamp: string;
  inputs?: JsonObject;
}
export interface ModelProjection {
  id: string;
  fields: JsonObject;
}
