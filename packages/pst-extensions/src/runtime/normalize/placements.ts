import {
  type ContributionKind,
  type ContributionRef,
  contributionRefId,
  type ExtensionPanelRegion,
  type PlacementContribution,
} from "@pstdio/sdk/extensions";
import type { NormalizedExtension, RuntimePlacementContribution } from "../../types/runtime";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator, RegistryIndex } from "./accumulator";
import { placementDeclarationSchema } from "./composition-declarations";
import { contributionArray, contributionRecordBase, uniqueContributions } from "./contribution-collection";
import { validateDeclaration } from "./declaration-diagnostic";
import { normalizePlacementTab } from "./placement-tab";
import { normalizeContributionRef } from "./references";
import { normalizePlacementItem } from "./resource-binding";

/** Main shows one page, so what an installed extension placed there opens in Side. */
const besideMain = (region: ExtensionPanelRegion) => (region === "main" ? "side" : region);

/** A mode that only offered Main needs Side for the placements that moved there. */
const provideSide = (runtime: Accumulator, { mode }: RuntimePlacementContribution) => {
  const record = runtime.modes.find(
    ({ contribution }) => contributionRefId(contribution.ref) === contributionRefId(mode),
  );
  if (!record || record.contribution.regions.includes("side")) return;
  record.contribution = { ...record.contribution, regions: [...record.contribution.regions, "side"] };
};

const normalizePlacement = (input: {
  ext: NormalizedExtension;
  source: LoadedExtensionSource;
  runtime: Accumulator;
  index: RegistryIndex;
  contribution: PlacementContribution;
  placementId: string;
}): RuntimePlacementContribution => {
  const { tab: _tab, replaces: _replaces, region, addableIn, movableTo, ...contribution } = input.contribution;
  const tab = normalizePlacementTab({ ...input, id: input.placementId, tab: input.contribution.tab });
  const normalizeRef = <Kind extends ContributionKind>(ref: ContributionRef<Kind>) =>
    normalizeContributionRef(input.ext, ref);
  return {
    ...contribution,
    ref: normalizeRef(input.contribution.ref),
    mode: normalizeRef(input.contribution.mode),
    region: besideMain(region),
    ...(addableIn ? { addableIn: [...new Set(addableIn.map(besideMain))] } : {}),
    ...(movableTo ? { movableTo: [...new Set(movableTo.map(besideMain))] } : {}),
    ...(tab ? { tab } : {}),
    item: normalizePlacementItem(input.ext, input.contribution.item),
  };
};

export const registerPlacements = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
  index: RegistryIndex,
) => {
  const contributions = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "placement",
    contributions: contributionArray<PlacementContribution>(source.definition.placements),
  });
  for (const contribution of contributions) {
    const base = contributionRecordBase(ext, source, "placement", contribution.id);
    if (
      !validateDeclaration({
        ext,
        source,
        runtime,
        kind: "placement",
        contribution,
        schema: placementDeclarationSchema,
      })
    )
      continue;
    const placement = normalizePlacement({ ext, source, runtime, index, contribution, placementId: base.id });
    if (contribution.region === "main") provideSide(runtime, placement);
    runtime.placements.push({ ...base, contribution: placement });
  }
};
