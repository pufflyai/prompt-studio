import type { ViewFilterGroup } from "./collection-view";
import type { JsonObject, JsonValue } from "./json";
import type { RecordPosition } from "./storage-items";
import type {
  RecordModelField,
  RecordModelOrder,
  RecordModelPredicate,
  RecordModelRelation,
} from "./storage-read-model-recipes";

export type * from "./storage-read-model-recipes";

export interface RecordReadModel {
  kinds: readonly string[];
  fields: Readonly<Record<string, RecordModelField>>;
  relations?: Readonly<Record<string, RecordModelRelation>>;
  hierarchy?: { id: string; parent: string; label: string; breadcrumb: string; separator: string };
}

export interface RecordReadModelSummary {
  groupBy?: readonly string[];
  metrics?: Readonly<Record<string, { operation: "sum" | "min" | "max"; field: string; when?: RecordModelPredicate }>>;
  /** Top-level typed nullish values coalesce to null; nested actual values stay intact. */
  fingerprint?: readonly string[];
}

export interface RecordReadModelPlan {
  model: string;
  parameters?: Readonly<
    Record<
      string,
      | { type: "string" | "number" | "boolean"; optional?: boolean; nullable?: boolean }
      | { type: "strings" | "view-filter"; optional?: boolean }
      | { type: "selection"; model: string; plans: readonly string[]; optional?: boolean }
    >
  >;
  fields: readonly string[];
  where?: RecordModelPredicate;
  orderBy: readonly RecordModelOrder[];
  summaries?: Readonly<Record<string, RecordReadModelSummary>>;
  /** Only the declared renderer fields may be used by this current Planner selector. */
  view?: {
    filterParameter?: string;
    searchParameter?: string;
    fields: Readonly<
      Record<string, { field: string; kind: "string" | "number" | "boolean" | "date" | "enum" | "enum-multi" }>
    >;
  };
}

/** Owner-relative storage plans. The host qualifies kinds; requests cannot name another owner. */
export interface RecordReadModelBundle {
  id: string;
  version: number;
  inputs?: Readonly<
    Record<
      string,
      {
        type: "string" | "number" | "boolean" | "array" | "object";
        source:
          | "parameter"
          | { setting: string }
          | { bundle?: string; model: string; plan?: string; field: string; limit: number };
        optional?: boolean;
      }
    >
  >;
  models: Readonly<Record<string, RecordReadModel>>;
  plans: Readonly<Record<string, RecordReadModelPlan>>;
}

/** Structural brands keep the host and self-contained published SDK declarations compatible. */
export type RecordModelReadAt = string & { readonly __modelReadAt: "RecordModelReadAt" };
export type RecordModelBinding = string & { readonly __modelBinding: "RecordModelBinding" };
export type RecordModelSelection = string & { readonly __modelSelection: "RecordModelSelection" };
export type RecordModelCursor = string & { readonly __modelCursor: "RecordModelCursor" };
export interface RecordModelReadOptions {
  signal?: AbortSignal;
}
export interface RecordModelSelected {
  selection: RecordModelSelection;
  at: RecordModelReadAt;
  /** Ordinary commit observation, distinct from the fail-on-change read token. */
  observed: RecordPosition;
}
export interface RecordModelProject {
  selection: RecordModelSelection;
  fields?: readonly string[];
  /** Projection ceiling is 500. Zero validates without selecting records. */
  limit?: number;
  offset?: number;
  after?: RecordModelCursor;
}
export interface RecordModelWindow {
  rows: { id: string; fields: JsonObject }[];
  at: RecordModelReadAt;
  observed: RecordPosition;
  after?: RecordModelCursor;
}
export interface RecordModelSummary {
  count: number;
  metrics: Record<string, number | null>;
  groups: { values: JsonValue[]; count: number; metrics: Record<string, number | null> }[];
  fingerprint?: string;
  at: RecordModelReadAt;
  observed: RecordPosition;
}
export interface RecordModelSelect {
  binding: RecordModelBinding;
  plan: string;
  args?: Record<string, JsonValue | ViewFilterGroup>;
  at?: RecordModelReadAt;
}
export interface RecordModelWatch extends Omit<RecordModelSelect, "at"> {
  fields?: readonly string[];
  limit?: number;
  offset?: number;
}
export interface RecordModelSubscription {
  ready: Promise<void>;
  close(): Promise<void>;
  closed: Promise<void>;
}

export interface RecordReadModels {
  prepare(
    input: { bundle: string; parameters?: JsonObject; at?: RecordModelReadAt },
    options?: RecordModelReadOptions,
  ): Promise<{ binding: RecordModelBinding; fingerprint: string; close(): Promise<void> }>;
  select(input: RecordModelSelect, options?: RecordModelReadOptions): Promise<RecordModelSelected>;
  project(input: RecordModelProject, options?: RecordModelReadOptions): Promise<RecordModelWindow>;
  summarize(
    input: { selection: RecordModelSelection; summary: string },
    options?: RecordModelReadOptions,
  ): Promise<RecordModelSummary>;
  validate(input: { at: RecordModelReadAt }, options?: RecordModelReadOptions): Promise<void>;
  watch(
    input: RecordModelWatch,
    observer: { next(update: RecordModelWindow & { seq: number }): void; error(error: unknown): void },
    options?: RecordModelReadOptions,
  ): RecordModelSubscription;
}
