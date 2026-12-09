import { type RefObject, useEffect, useRef } from "react";
import type { HostApi, ThemePreference } from "../contract";
import { collectChakraThemeVariables, collectThemeStyleRules, resolveActiveTheme } from "./theme";

export const useFrameTheme = (input: {
  theme: ThemePreference;
  themeRoot: RefObject<(() => HTMLElement | null) | undefined>;
  initialized: RefObject<boolean>;
  remote: RefObject<Pick<HostApi, "themeUpdate"> | null>;
}) => {
  const { theme, themeRoot, initialized, remote } = input;
  const lastSent = useRef<string | null>(null);
  useEffect(() => {
    if (!initialized.current) return;
    const root = themeRoot.current?.();
    const message = { theme: resolveActiveTheme(theme, root), variables: collectChakraThemeVariables(root) };
    lastSent.current = JSON.stringify(message);
    remote.current?.themeUpdate({ ...message, styles: collectThemeStyleRules() });
  }, [theme, themeRoot, initialized, remote]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof MutationObserver === "undefined") return;
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = null;
        if (!initialized.current) return;
        const root = themeRoot.current?.();
        const message = { theme: resolveActiveTheme(theme, root), variables: collectChakraThemeVariables(root) };
        // Most observed changes (such as a dialog locking body scroll) leave the theme as it was: skip
        // those, and with them the stylesheet scan.
        const key = JSON.stringify(message);
        if (key === lastSent.current) return;
        lastSent.current = key;
        remote.current?.themeUpdate({ ...message, styles: collectThemeStyleRules() });
      });
    };
    const observer = new MutationObserver(schedule);
    const options = { attributeFilter: ["class", "data-color-mode", "data-theme", "style"], attributes: true };
    const root = themeRoot.current?.();
    observer.observe(root ?? document.documentElement, options);
    if (!root) observer.observe(document.body, options);
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [theme, themeRoot, initialized, remote]);
};
