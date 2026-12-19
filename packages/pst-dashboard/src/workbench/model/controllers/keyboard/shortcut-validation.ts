import {
  detectPlatform,
  getKeyboardLayoutStore,
  normalizeHotkey,
  type ParsedHotkeyChord,
  PUNCTUATION_CODE_MAP,
  parseHotkey,
  validateHotkey,
} from "@tanstack/hotkeys";
import { listReservedKeybindings, withNamedKeyCase } from "pstdio-api-contracts";
import { workbenchText } from "@/workbench/model/shared/localization";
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

const symbol = (key: string) => /^[^\p{L}\p{N}\s]$/u.test(key);
const logicalKey = (key?: string) => (key === "Plus" ? "+" : key);

// The layout API supplies unshifted legends only. These number-row legends cover the US and
// German shifted events supported by the dispatcher, even when the browser omits its layout map.
const shiftedUS = ")!@#$%^&*(";
const shiftedGerman = '=!"§$%&/()';
const digitOverlaps = (digit: string, shifted: boolean, typed: string, explicitlyShifted: boolean) => {
  const layout = getKeyboardLayoutStore().state;
  if (!shifted) return !explicitlyShifted && layout?.get(`Digit${digit}`) === typed;
  const row = Number(digit);
  // Distinguish QWERTZ and US QWERTY when the layout reports their identifying legends.
  if (layout?.get("Minus") === "ß") return typed === shiftedGerman[row];
  if (layout?.get("BracketLeft") === "[" && layout.get("Minus") === "-") return typed === shiftedUS[row];
  return typed === shiftedUS[row] || typed === shiftedGerman[row];
};

const chordsOverlap = (first: ParsedHotkeyChord, second: ParsedHotkeyChord) => {
  if (first.ctrl !== second.ctrl || first.meta !== second.meta || first.alt !== second.alt) return false;
  if (first.code && second.code) return normalizeHotkey(first) === normalizeHotkey(second);
  const [physical, logical] = first.code ? [first, second] : [second, first];
  const layout = getKeyboardLayoutStore().state;
  const key = logicalKey(logical.key);
  if (!key) return false;
  const other = physical.code
    ? (layout?.get(physical.code) ?? keypadOperators.get(physical.code) ?? conventionalKey(physical.code))
    : logicalKey(physical.key);
  if (!other) return false;
  if (key.toUpperCase() === other.toUpperCase())
    return physical.shift === logical.shift || (symbol(key) && (!physical.code || physical.shift));

  // Only digits have an independent logical-key match by event.code. Distinct logical
  // punctuation always needs distinct event.key values, even when the US legends share a key.
  const digit = physical.code ? physical.code.match(/^Digit([0-9])$/)?.[1] : other;
  if (digit && /^[0-9]$/.test(digit)) return digitOverlaps(digit, physical.shift, key, logical.shift);
  if (!physical.code && /^[0-9]$/.test(key)) return digitOverlaps(key, logical.shift, other, physical.shift);
  return Boolean(physical.code && physical.shift && shiftedKeys.get(key) === other);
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
  if (isTypingKeybinding(steps)) throw new Error(workbenchText("shortcutNeedsModifier"));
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
