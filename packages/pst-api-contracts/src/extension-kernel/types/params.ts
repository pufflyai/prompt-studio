import type { Localizable } from "../l10n";
import type { CommandRef } from "./commands";
import type { JsonObject } from "./json";
import type { ResourceRef } from "./resources";

export type ParamType =
  | "text"
  | "longtext"
  | "markdown"
  | "number"
  | "boolean"
  | "select"
  | "multi-select"
  | "files"
  | "harness"
  | "template"
  | "resource"
  | "workspace"
  | "json"
  | "list";

type ParamRequired<TRequired extends boolean | undefined> = TRequired extends true
  ? { required: true }
  : TRequired extends false
    ? { required: false }
    : { required?: boolean };

type ParamBase<TValue, TRequired extends boolean | undefined = boolean | undefined> = {
  label?: Localizable<string>;
  description?: Localizable<string>;
  defaultValue?: TValue;
  metadata?: JsonObject;
  resolvedFrom?: "resource";
} & ParamRequired<TRequired>;

export type TextParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<string, TRequired> & {
  type: "text";
};

export type LongTextParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  string,
  TRequired
> & {
  type: "longtext";
};

// Markdown source text. Rendered with the rich-text editor rather than a plain
// textarea, so formatting survives the round trip.
export type MarkdownParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  string,
  TRequired
> & {
  type: "markdown";
  placeholder?: Localizable<string>;
};

export type NumberParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<number, TRequired> & {
  type: "number";
};

// Files chosen by the user. The value reaching a command is the list of upload
// refs, not the browser File objects — the host uploads before it invokes.
export type FilesParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<string[], TRequired> & {
  type: "files";
  multiple?: boolean;
  /** Passed through to the picker, e.g. "image/*". */
  accept?: string;
};

export type BooleanParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  boolean,
  TRequired
> & {
  type: "boolean";
};

export type ParamValueRef = { kind: "param-value"; key: string };

export interface ParamOptionSource {
  command: CommandRef;
  valueField: string;
  labelField: string;
  params?: Record<string, unknown | ParamValueRef>;
}

export type ParamOption = {
  label: string;
  /** Translated display label; label remains the string fallback for existing consumers. */
  localizedLabel?: Localizable<string>;
  value: string;
  icon?: string;
};

export type SelectParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<string, TRequired> & {
  type: "select";
  options: ParamOption[] | ParamOptionSource;
  allowCustomValues?: boolean;
};

export type MultiSelectParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  string[],
  TRequired
> & {
  type: "multi-select";
  options: ParamOption[] | ParamOptionSource;
  allowCustomValues?: boolean;
};

export type HarnessParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  { harnessId: string; model?: string; params?: Record<string, string | boolean>; instructions?: string },
  TRequired
> & {
  type: "harness";
};

export type TemplateParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  string,
  TRequired
> & {
  type: "template";
  templateType: string;
};

export type ResourceParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  ResourceRef,
  TRequired
> & {
  type: "resource";
  resourceType: string;
};

// Where the command's work runs: a workspace provider and the params it declares,
// e.g. `{ providerId: "pstdio.worktree", params: { base: "main" } }`. The host
// renders the same provider form as its "Create workspace" dialog.
export type WorkspaceParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  { providerId: string; params?: JsonObject },
  TRequired
> & {
  type: "workspace";
  /** Provider ids the user may choose from. Omit to offer every provider. */
  providers?: string[];
};

export type JsonParam<T = unknown, TRequired extends boolean | undefined = boolean | undefined> = ParamBase<
  T,
  TRequired
> & {
  type: "json";
};

// A repeatable string flag on the CLI (`--tag a --tag b` → ["a", "b"]); a plain
// string array everywhere else.
export type ListParam<TRequired extends boolean | undefined = boolean | undefined> = ParamBase<string[], TRequired> & {
  type: "list";
};

export type ParamDescriptor<TValue = unknown, TRequired extends boolean | undefined = boolean | undefined> =
  | TextParam<TRequired>
  | LongTextParam<TRequired>
  | MarkdownParam<TRequired>
  | NumberParam<TRequired>
  | BooleanParam<TRequired>
  | SelectParam<TRequired>
  | MultiSelectParam<TRequired>
  | FilesParam<TRequired>
  | HarnessParam<TRequired>
  | TemplateParam<TRequired>
  | ResourceParam<TRequired>
  | WorkspaceParam<TRequired>
  | JsonParam<TValue, TRequired>
  | ListParam<TRequired>;

export type ParamObjectSchema = Record<string, ParamDescriptor>;

export type ParamValue<TDescriptor extends ParamDescriptor> = TDescriptor extends ParamDescriptor<infer V> ? V : never;

type RequiredParamKeys<TSchema extends ParamObjectSchema> = {
  [K in keyof TSchema]: TSchema[K] extends { required: true } ? K : never;
}[keyof TSchema];

type OptionalParamKeys<TSchema extends ParamObjectSchema> = Exclude<keyof TSchema, RequiredParamKeys<TSchema>>;

export type ParamsOf<TSchema extends ParamObjectSchema> = {
  [K in RequiredParamKeys<TSchema>]: ParamValue<TSchema[K]>;
} & {
  [K in OptionalParamKeys<TSchema>]?: ParamValue<TSchema[K]>;
};
