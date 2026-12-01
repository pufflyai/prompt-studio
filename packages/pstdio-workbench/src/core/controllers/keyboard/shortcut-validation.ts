import {
  detectPlatform,
  getKeyboardLayoutStore,
  normalizeHotkey,
  type ParsedHotkeyChord,
  PUNCTUATION_CODE_MAP,
  parseHotkey,
  validateHotkey,
} from "@tanstack/hotkeys";
import { isShortcutInputKey, listReservedKeybindings, withNamedKeyCase } from "pstdio-api-contracts";
import { getKeybindingSteps, isTypingKeybinding } from "../../registries/keybindings/keybinding-registry";
import {
  readShortcutPreferences,
  type ShortcutAssignment,
  sharedShortcutLayer,
} from "../../registries/keybindings/shortcut-preferences";
import type { WorkbenchCore } from "../../workbench-core-types";

export const validateShortcutAlias = (aliases: Record<string, string>, id: string, alias: string) => {
  if (alias && !/^[A-Z0-9]+$/.test(alias)) throw new Error("Use letters and numbers for an alias.");
  if (
    alias &&
    Object.entries(aliases).some(
      ([owner, value]) => owner !== id && (value.startsWith(alias) || alias.startsWith(value)),
    )
  )
    throw new Error("An alias cannot share a prefix with another extension.");
};
// Standard shifted forms can match both a punctuation shortcut and a key-position shortcut.
const shiftedKeys = new Map([
  ["~", "`"],
  ["!", "1"],
  ["@", "2"],
  ["#", "3"],
  ["$", "4"],
  ["%", "5"],
  ["^", "6"],
  ["&", "7"],
  ["*", "8"],
  ["(", "9"],
  [")", "0"],
  ["_", "-"],
  ["+", "="],
  ["{", "["],
  ["}", "]"],
  ["|", "\\"],
  [":", ";"],
  ['"', "'"],
  ["<", ","],
  [">", "."],
  ["?", "/"],
]);

const keypadOperators = new Map([
  ["NumpadAdd", "+"],
  ["NumpadSubtract", "-"],
  ["NumpadMultiply", "*"],
  ["NumpadDivide", "/"],
  ["NumpadDecimal", "."],
  ["NumpadComma", ","],
  ["NumpadEqual", "="],
]);

const conventionalKey = (code: string) => {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^(Digit|Numpad)[0-9]$/.test(code)) return code.at(-1);
  if (code === "NumpadEnter") return "Enter";
  return PUNCTUATION_CODE_MAP[code as keyof typeof PUNCTUATION_CODE_MAP] ?? code;
};

const comparableChord = (parsed: ParsedHotkeyChord) => {
  const layout = getKeyboardLayoutStore().state;
  const key = parsed.code ? (layout?.get(parsed.code) ?? conventionalKey(parsed.code)) : parsed.key;
  if (key && isShortcutInputKey(key === "Plus" ? "+" : key)) {
    const logical = key === "Plus" ? "+" : key;
    const unshifted = layout && [...layout.values()].includes(logical) ? undefined : shiftedKeys.get(logical);
    return normalizeHotkey({
      ...parsed,
      code: undefined,
      key: unshifted ?? logical,
      shift: parsed.shift || !!unshifted,
    });
  }
  return normalizeHotkey(parsed);
};

const chordsOverlap = (first: ParsedHotkeyChord, second: ParsedHotkeyChord) => {
  if (first.code && second.code) return normalizeHotkey(first) === normalizeHotkey(second);
  const [physical, logical] = first.code ? [first, second] : [second, first];
  const keypad = physical.code && keypadOperators.get(physical.code);
  if (keypad && logical.key) {
    // Keypad operators can type the symbol without the Shift required on the main keyboard.
    return (
      normalizeHotkey({
        ...physical,
        code: undefined,
        key: getKeyboardLayoutStore().state?.get(physical.code!) ?? keypad,
        shift: physical.shift && logical.shift,
      }) === normalizeHotkey({ ...logical, key: logical.key === "Plus" ? "+" : logical.key })
    );
  }
  return comparableChord(first) === comparableChord(second);
};

const parseStep = (step: string) => parseHotkey(withNamedKeyCase(step));

// A temporarily unavailable command still owns its keys when its view regains focus.
export const validateDirectShortcutCollision = (core: WorkbenchCore, id: string, steps: string[]) => {
  const chords = steps.map(parseStep);
  const { overrides } = readShortcutPreferences(core.preferences);
  const collision = core.keyboard.catalog().find((candidate) => {
    if (candidate.id === id || overrides[candidate.id]?.disabled || candidate.binding.layer) return false;
    const other = getKeybindingSteps(candidate.binding.keybinding).map(parseStep);
    const sharedLength = Math.min(chords.length, other.length);
    return (
      sharedLength > 0 && chords.slice(0, sharedLength).every((chord, index) => chordsOverlap(chord, other[index]!))
    );
  });
  if (collision) throw new Error(`Already assigned to ${collision.label}.`);
};
export const validateShortcutAssignment = (core: WorkbenchCore, id: string, assignment: ShortcutAssignment) => {
  if (assignment.disabled) return;
  const binding = core.keybindings.listCatalog().find((binding) => core.keybindings.getId(binding) === id);
  const assigned = assignment.layer === "direct" ? undefined : (assignment.layer ?? binding?.layer);
  const layer = assigned ? sharedShortcutLayer(assigned) : undefined;
  const steps = getKeybindingSteps(assignment.keybinding ?? binding?.keybinding ?? "").map(withNamedKeyCase);
  if (!steps.length) return;
  if (layer) {
    if (steps.some((step) => !(/^[a-z0-9]$/i.test(step) || step === "ArrowLeft" || step === "ArrowRight")))
      throw new Error("Layer shortcuts use letters or numbers separated by spaces.");
    const key = steps.join(" ").toUpperCase();
    const overlap = core.keyboard.catalog().some((candidate) => {
      if (candidate.id === id || candidate.binding.layer !== layer) return false;
      const other = getKeybindingSteps(candidate.binding.keybinding).join(" ").toUpperCase();
      return other && (other.startsWith(`${key} `) || key.startsWith(`${other} `));
    });
    if (overlap) throw new Error("A layer shortcut cannot share a strict prefix with another shortcut.");
    return;
  }
  for (const step of steps) if (!validateHotkey(step).valid) throw new Error(`Invalid shortcut: ${step}`);
  if (isTypingKeybinding(steps)) throw new Error("Add Ctrl, Cmd or Alt. A key alone or with Shift types text.");
  const platform = detectPlatform();
  const reservedPlatform = platform === "windows" ? "win" : platform;
  const reserved = listReservedKeybindings().find(
    (entry) =>
      (!entry.platforms || entry.platforms.includes(reservedPlatform)) &&
      steps.some((step) => chordsOverlap(parseStep(step), parseStep(entry.chord))),
  );
  if (reserved) throw new Error(`Reserved shortcut: ${reserved.description}.`);
  validateDirectShortcutCollision(core, id, steps);
  if (steps.some((step) => /^(Escape|Enter|ArrowLeft|ArrowRight)$/i.test(step)))
    throw new Error("Use a modifier for a direct navigation shortcut.");
};
