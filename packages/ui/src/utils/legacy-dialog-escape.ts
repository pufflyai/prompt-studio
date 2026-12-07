import { createContext, useContext, useEffectEvent, useLayoutEffect } from "react";
import { useUiScope, useUiScopeViewActivity } from "./ui-scope";

export type LegacyOverlayEscape = (event: KeyboardEvent) => boolean;
export const LegacyDialogEscapeContext = createContext<Set<LegacyOverlayEscape> | null>(null);

/** A temporary registration for an overlay inside a legacy dialog. See ADR 0165. */
export const useLegacyDialogEscape = (open: boolean, handleEscape: LegacyOverlayEscape) => {
  const owner = useContext(LegacyDialogEscapeContext);
  const scope = useUiScope();
  const activity = useUiScopeViewActivity();
  const dismiss = useEffectEvent(handleEscape);
  const active = (scope?.active ?? true) && activity.active;

  useLayoutEffect(() => {
    if (!owner || !open || !active) return;
    const delegate = (event: KeyboardEvent) => dismiss(event);
    owner.add(delegate);
    return () => {
      owner.delete(delegate);
    };
  }, [active, owner, open]);
};
