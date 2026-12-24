import { contributionRefId, type ResourceHierarchyProvider, type ResourceKindDefinition } from "@pstdio/sdk/extensions";
import type { NormalizedExtension } from "../../types/runtime";
import type { LoadedExtensionSource } from "../loader";
import { type Accumulator, isRecord } from "./accumulator";
import { contributionArray, contributionRecordBase, uniqueContributions } from "./contribution-collection";
import {
  contributionId,
  normalizeContributionRef,
  resolveResourceKindReference,
  resourceKindReferences,
} from "./references";

type ResourceKindResolver = NonNullable<ResourceKindDefinition["resolve"]>;

const recordBase = (ext: NormalizedExtension, source: LoadedExtensionSource, localId: string) => ({
  id: contributionId(ext, localId),
  localId,
  extensionId: ext.id,
  name: ext.name,
  sourcePath: source.sourcePath,
});

const normalizeResourceMenuSlots = (value: unknown) =>
  Array.isArray(value)
    ? Object.fromEntries(
        value.flatMap((slot) =>
          isRecord(slot) && typeof slot.id === "string" && typeof slot.placement === "string"
            ? [
                [
                  slot.id,
                  {
                    placement: slot.placement,
                    label: slot.label,
                    external: slot.access === "public",
                    order: slot.order,
                  },
                ],
              ]
            : [],
        ),
      )
    : (value ?? {});

const resourceSlots = (source: LoadedExtensionSource, contribution: ResourceKindDefinition) => {
  const groups = (source.definition.surface ?? []).flatMap((element) =>
    element.kind === "resource" && element.resource.id === contribution.id ? [element] : [],
  );
  const legacy = normalizeResourceMenuSlots(contribution.menuSlots);
  if (!groups.length || !isRecord(legacy)) return legacy;
  const slots = normalizeResourceMenuSlots(groups);
  return isRecord(slots) ? { ...legacy, ...slots } : legacy;
};

export const collectCompositionContributions = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
) => {
  const resourceKinds = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "resource-kind",
    contributions: contributionArray<ResourceKindDefinition>(source.definition.resourceKinds),
  });
  for (const contribution of resourceKinds) {
    const localId = contribution.id;
    if (!isRecord(contribution)) continue;
    const menuSlots = resourceSlots(source, contribution);
    if (!isRecord(menuSlots)) continue;
    runtime.resourceKinds.push({
      ...recordBase(ext, source, localId),
      id: `${ext.id}.${localId}`,
      paths: contribution.paths?.map((path) => ({
        prefix: path.prefix,
        resolveCommand: contributionRefId(path.resolve, ext.id),
      })),
      ...(isRecord(contribution.resolve)
        ? { resolveCommandId: contributionRefId(contribution.resolve as ResourceKindResolver, ext.id) }
        : {}),
      ...(isRecord(contribution.resolveMany)
        ? { resolveManyCommandId: contributionRefId(contribution.resolveMany as ResourceKindResolver, ext.id) }
        : {}),
      ...(isRecord(contribution.relatedOpenings)
        ? { relatedOpeningsCommandId: contributionRefId(contribution.relatedOpenings as ResourceKindResolver, ext.id) }
        : {}),
      contribution: {
        ...contribution,
        menuSlots,
        ...(isRecord(contribution.ref)
          ? { ref: normalizeContributionRef(ext, contribution.ref as unknown as ResourceKindDefinition["ref"]) }
          : {}),
      } as (typeof runtime.resourceKinds)[number]["contribution"],
    });
  }

  const providers = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "resource-hierarchy-provider",
    contributions: contributionArray<ResourceHierarchyProvider>(source.definition.resourceHierarchyProviders),
  });
  for (const provider of providers) {
    if (!isRecord(provider.resourceKind) || typeof provider.parent !== "function") continue;
    const resourceKind = normalizeContributionRef(ext, provider.resourceKind);
    runtime.resourceHierarchyProviders.push({
      ...contributionRecordBase(ext, source, "resource-hierarchy-provider", provider.id),
      resourceKindId: `${resourceKind.extensionId}.${resourceKind.id}`,
      provider: { ...provider, ref: normalizeContributionRef(ext, provider.ref), resourceKind },
    });
  }
};

// Resource kind references resolve after every extension is collected, so a
// cross-extension reference is independent of source order.
export const resolveCompositionResourceKindReferences = (runtime: Accumulator) => {
  const references = resourceKindReferences(runtime.resourceKinds);
  runtime.resourceHierarchyProviders = runtime.resourceHierarchyProviders.map((provider) => ({
    ...provider,
    resourceKindId: resolveResourceKindReference(provider.resourceKindId, references),
  }));
  return references;
};
