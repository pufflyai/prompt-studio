import { useQuery } from "@tanstack/react-query";
import { contractRefId } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { getApiClient } from "@/lib/api";
import { executeExtensionCommandValue } from "@/shared/extensions/api";

const extensionId = "pstdio.agent-profiles";
const contract = contractRefId({ extensionId, id: "profiles.list.v1" });
const params = z.record(z.string(), z.union([z.string(), z.boolean()])).optional();
const profile = z.object({
  id: z.string(),
  name: z.string(),
  harnessId: z.string(),
  model: z.string().optional(),
  params,
  effectiveParams: params,
  reason: z.string().optional(),
  supportsTextGeneration: z.boolean(),
});
export type HarnessPreset = z.infer<typeof profile>;

const loadPresets = async (projectId: string, signal: AbortSignal) => {
  const { commands } = await getApiClient().extensions.listCommands(projectId, { implements: contract });
  const provider = commands[0];
  if (commands.length !== 1 || provider?.extensionId !== extensionId) return [];
  const result = await executeExtensionCommandValue(projectId, provider.id, {}, signal);
  return z.object({ profiles: z.array(profile) }).parse(result).profiles;
};

interface PresetOptions {
  profileId?: string;
  lockedHarness?: string;
  requires?: "text-generation";
  onSelect: (preset: HarnessPreset) => void;
}

export const useHarnessPresets = (projectId: string | undefined, options: PresetOptions) => {
  const { profileId, lockedHarness, requires, onSelect } = options;
  const query = useQuery({
    queryKey: ["harness-presets", projectId],
    enabled: Boolean(projectId),
    queryFn: ({ signal }) => loadPresets(projectId!, signal),
    retry: false,
  });
  const profiles = (query.isError ? [] : (query.data ?? [])).filter(
    (p) =>
      (lockedHarness === undefined || p.harnessId === lockedHarness) &&
      (requires !== "text-generation" || p.supportsTextGeneration || p.id === profileId),
  );
  const presets = profiles.map((p) => {
    const reason =
      p.reason ?? (requires && !p.supportsTextGeneration ? "This preset cannot generate text." : undefined);
    return {
      id: p.id,
      name: p.name,
      description: reason ?? [p.harnessId.split(".").at(-1), p.model ?? "Default model"].join(" · "),
      disabled: Boolean(reason),
    };
  });
  if (profileId && !presets.some((p) => p.id === profileId)) {
    presets.push({
      id: profileId,
      name: query.isLoading ? "Loading preset…" : "Missing preset",
      description: "Enable Agent profiles or choose another preset on this device.",
      disabled: true,
    });
  }
  const selected = presets.find((p) => p.id === profileId);
  return {
    selected,
    current: selected?.disabled ? undefined : profiles.find((p) => p.id === profileId),
    menu: {
      presets: query.isFetching ? presets.map((preset) => ({ ...preset, disabled: true })) : presets,
      selectedPreset: profileId,
      onOpenPresets: () => {
        if (projectId) void query.refetch({ cancelRefetch: false });
      },
      onPresetChange: (id: string) => {
        if (query.isFetching) return;
        const preset = profiles.find((p) => p.id === id);
        if (preset && !presets.find((p) => p.id === id)?.disabled) onSelect(preset);
      },
    },
  };
};
