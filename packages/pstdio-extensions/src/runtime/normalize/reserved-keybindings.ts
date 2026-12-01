import { normalizeHotkey } from "@tanstack/hotkeys";
import {
  listReservedKeybindings,
  type ReservedKeybindingEntry,
  type ReservedKeybindingPlatform,
  type ReservedKeybindingReason,
  withNamedKeyCase,
} from "pstdio-api-contracts";

export { listReservedKeybindings, type ReservedKeybindingPlatform, type ReservedKeybindingReason };

const TANSTACK_PLATFORMS: Record<ReservedKeybindingPlatform, "mac" | "linux" | "windows"> = {
  linux: "linux",
  mac: "mac",
  win: "windows",
};

const ALL_PLATFORMS: readonly ReservedKeybindingPlatform[] = ["mac", "linux", "win"];

export interface ReservedKeybindingMatch {
  platform: ReservedKeybindingPlatform;
  chord: string;
  canonicalChord: string;
  reason: ReservedKeybindingReason;
  description: string;
}

const canonicalize = (chord: string, platform: ReservedKeybindingPlatform) =>
  normalizeHotkey(withNamedKeyCase(chord), TANSTACK_PLATFORMS[platform]);

const buildReservedIndex = () => {
  const byPlatform = new Map<ReservedKeybindingPlatform, Map<string, ReservedKeybindingEntry>>();
  for (const platform of ALL_PLATFORMS) byPlatform.set(platform, new Map());

  for (const entry of listReservedKeybindings()) {
    const platforms = entry.platforms ?? ALL_PLATFORMS;
    for (const platform of platforms) {
      const canonical = canonicalize(entry.chord, platform);
      byPlatform.get(platform)?.set(canonical, entry);
    }
  }

  return byPlatform;
};

const reservedIndex = buildReservedIndex();

export const findReservedKeybindingConflict = (
  chord: string,
  platform: ReservedKeybindingPlatform,
): ReservedKeybindingMatch | undefined => {
  const canonical = canonicalize(chord, platform);
  const entry = reservedIndex.get(platform)?.get(canonical);
  if (!entry) return undefined;
  return {
    platform,
    chord,
    canonicalChord: canonical,
    reason: entry.reason,
    description: entry.description,
  };
};

export const findReservedKeybindingConflicts = (
  chordsByPlatform: Partial<Record<ReservedKeybindingPlatform, string>>,
): ReservedKeybindingMatch[] => {
  const conflicts: ReservedKeybindingMatch[] = [];
  for (const platform of ALL_PLATFORMS) {
    const chord = chordsByPlatform[platform];
    if (!chord) continue;
    const conflict = findReservedKeybindingConflict(chord, platform);
    if (conflict) conflicts.push(conflict);
  }
  return conflicts;
};

export const findFirstReservedKeybindingConflict = (
  chordsByPlatform: Partial<Record<ReservedKeybindingPlatform, string>>,
): ReservedKeybindingMatch | undefined => findReservedKeybindingConflicts(chordsByPlatform)[0];
