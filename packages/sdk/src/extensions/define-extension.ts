import type {
  ExtensionDefinition,
  ExtensionSettingProperty,
  ImplementedContract,
  ParamObjectSchema,
  ParamsOf,
  ViewContribution,
} from "pst-api-contracts/extension-kernel";
import { collectionQueryIndex } from "./collection-view";
import { composeViews } from "./compose-views";
import type { DefinedView } from "./define-view";
import { type AuthoredResourceKind, type ResourceKindExtension, splitResourceKinds } from "./resource-actions";

type SettingValue<TProperty> = TProperty extends { type: "boolean" }
  ? boolean
  : TProperty extends { type: "number" }
    ? number
    : TProperty extends { type: "string" }
      ? string
      : TProperty extends { type: "array" }
        ? unknown[]
        : TProperty extends { type: "object" }
          ? Record<string, unknown>
          : unknown;

export type SettingsMap<TSettings> = TSettings extends {
  properties: infer TProperties extends Record<string, ExtensionSettingProperty>;
}
  ? { [K in keyof TProperties & string]: SettingValue<TProperties[K]> }
  : Record<string, never>;

// Inline literals have no defineCommand call. Check each concrete handler
// before its type is erased by the heterogeneous extension command list.
type CheckedCommand<C> = C extends { implements: readonly unknown[]; run: (...args: never[]) => infer R }
  ? C & {
      implements: readonly ImplementedContract<
        C extends { params: infer S extends ParamObjectSchema } ? ParamsOf<S> : Record<string, never>,
        Awaited<R>
      >[];
    }
  : "implements" extends keyof C
    ? C
    : C & { implements?: never };
type InlineContracts<T> = T extends { commands: infer Commands extends readonly unknown[] }
  ? {
      commands: { [K in keyof Commands]: CheckedCommand<Commands[K]> };
    }
  : unknown;

type NoExtraFields<Definition, Contract> = Definition & Record<Exclude<keyof Definition, keyof Contract>, never>;

type AuthoredExtension = Omit<ExtensionDefinition, "views" | "resourceKinds" | "resourceActions"> & {
  views?: readonly DefinedView[];
  resourceKinds?: readonly (AuthoredResourceKind | ResourceKindExtension)[];
};

/**
 * Type an extension's contribution arrays. Package identity stays in package.json.
 * Use the contribution helpers so every independently addressable item has a local
 * id and typed ref before it reaches this boundary.
 */
export const defineExtension = <const TDefinition extends AuthoredExtension>(
  extension: NoExtraFields<TDefinition, AuthoredExtension> & InlineContracts<NoInfer<TDefinition>>,
) => {
  // Every module is loaded by now, so views and commands can refer to each other.
  const views = composeViews(extension.views ?? [], extension.commands ?? []);
  const { resourceKinds, resourceActions } = splitResourceKinds(extension.resourceKinds ?? []);
  const installed = [...(extension.storageIndexes ?? [])];
  for (const { body } of views) {
    const index = collectionQueryIndex("query" in body ? body.query : undefined);
    if (!index) continue;
    const existing = installed.find(({ name }) => name === index.name);
    if (existing && JSON.stringify(existing) !== JSON.stringify(index))
      throw new Error(`Different collection projections share index ${index.name}`);
    if (!existing) installed.push(index);
  }
  return {
    ...extension,
    views,
    ...(extension.resourceKinds && { resourceKinds }),
    ...(resourceActions.length && { resourceActions }),
    ...(installed.length && { storageIndexes: installed }),
  } as unknown as Omit<TDefinition, "views" | "resourceKinds"> &
    Pick<ExtensionDefinition, "storageIndexes" | "resourceKinds" | "resourceActions"> & {
      views: readonly ViewContribution[];
    };
};
