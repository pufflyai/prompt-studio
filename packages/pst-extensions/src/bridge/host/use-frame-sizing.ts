import { createContext, type RefObject, useContext, useEffect, useRef, useState } from "react";
import type { HostApi, WebviewSizing } from "../contract";

/** Resizing a retained guest must never replace its browsing context. */
export const useFrameSizing = (
  sizing: WebviewSizing | undefined,
  initialized: RefObject<boolean>,
  remote: RefObject<Pick<HostApi, "sizingUpdate"> | null>,
) => {
  const current = useRef(sizing);
  current.current = sizing;
  useEffect(() => {
    if (initialized.current) remote.current?.sizingUpdate?.({ sizing });
  }, [sizing, initialized, remote]);
  return current;
};

export const PopoverWidthContext = createContext<((width: number) => void) | undefined>(undefined);

export const useFrameWidth = (sizing: WebviewSizing | undefined) => {
  const [contentWidth, setContentWidth] = useState(0);
  const setPopoverWidth = useContext(PopoverWidthContext);
  useEffect(() => {
    if (sizing === "bounded-height") setPopoverWidth?.(contentWidth);
  }, [sizing, contentWidth, setPopoverWidth]);
  return [contentWidth, setContentWidth] as const;
};
