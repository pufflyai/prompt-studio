import { PaletteShortcut } from "@pstdio/ui";
import type { KeyboardState } from "../../model/controllers/keyboard/keyboard-controller";
import type { ResolvedShortcut } from "../../model/controllers/keyboard/shortcut-catalog";
import { shortcutOpeningChord } from "../../model/controllers/keyboard/shortcut-menu";

interface KeyboardSequenceProps {
  state: KeyboardState;
  catalog: ResolvedShortcut[];
}

export const KeyboardSequence = (props: KeyboardSequenceProps) => {
  const { state, catalog } = props;
  const opening = shortcutOpeningChord(catalog);
  const steps = [...state.path, ...(state.lastKey ? [state.lastKey] : [])];
  return <PaletteShortcut binding={[opening, ...steps]} />;
};
