import type { WorkbenchWidgetPlacement } from "../../model";

export interface WorkbenchOverlayWidgetConfig {
  size?: "xs" | "sm" | "md" | "lg" | "xl" | "cover" | "full";
  placement?: "center" | "top" | "bottom";
  scrollBehavior?: "inside" | "outside";
  closeOnEscape?: boolean;
  closeOnInteractOutside?: boolean;
  /** Controls dialog semantics. Every workbench overlay blocks background pointer input. */
  modal?: boolean;
  preventScroll?: boolean;
  trapFocus?: boolean;
  motionPreset?: "scale" | "slide-in-bottom" | "slide-in-top" | "slide-in-left" | "slide-in-right" | "none";
  role?: "dialog" | "alertdialog";
  contentHeight?: string;
  contentMaxHeight?: string;
  contentMinHeight?: string;
  contentWidth?: string;
  contentMaxWidth?: string;
  /** Overlays add a title header (page dialogs) and a close button by default. Turn this off when the view
   * supplies its own header, including any close control. */
  showHeader?: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringValue = (record: Record<string, unknown>, key: string) => {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
};

const booleanValue = (record: Record<string, unknown>, key: string) => {
  const value = record[key];
  return typeof value === "boolean" ? value : undefined;
};

const resolveOverlayConfig = (config: unknown): WorkbenchOverlayWidgetConfig => {
  if (!isRecord(config)) return {};

  const overlayConfig: WorkbenchOverlayWidgetConfig = {};
  const size = stringValue(config, "size");
  const placement = stringValue(config, "placement");
  const scrollBehavior = stringValue(config, "scrollBehavior");
  const closeOnEscape = booleanValue(config, "closeOnEscape");
  const closeOnInteractOutside = booleanValue(config, "closeOnInteractOutside");
  const modal = booleanValue(config, "modal");
  const preventScroll = booleanValue(config, "preventScroll");
  const trapFocus = booleanValue(config, "trapFocus");
  const motionPreset = stringValue(config, "motionPreset");
  const role = stringValue(config, "role");
  const contentHeight = stringValue(config, "contentHeight");
  const contentMaxHeight = stringValue(config, "contentMaxHeight");
  const contentMinHeight = stringValue(config, "contentMinHeight");
  const contentWidth = stringValue(config, "contentWidth");
  const contentMaxWidth = stringValue(config, "contentMaxWidth");
  const showHeader = booleanValue(config, "showHeader");

  if (size) overlayConfig.size = size as WorkbenchOverlayWidgetConfig["size"];
  if (placement) overlayConfig.placement = placement as WorkbenchOverlayWidgetConfig["placement"];
  if (scrollBehavior) overlayConfig.scrollBehavior = scrollBehavior as WorkbenchOverlayWidgetConfig["scrollBehavior"];
  if (closeOnEscape !== undefined) overlayConfig.closeOnEscape = closeOnEscape;
  if (closeOnInteractOutside !== undefined) overlayConfig.closeOnInteractOutside = closeOnInteractOutside;
  if (modal !== undefined) overlayConfig.modal = modal;
  if (preventScroll !== undefined) overlayConfig.preventScroll = preventScroll;
  if (trapFocus !== undefined) overlayConfig.trapFocus = trapFocus;
  if (motionPreset) overlayConfig.motionPreset = motionPreset as WorkbenchOverlayWidgetConfig["motionPreset"];
  if (role) overlayConfig.role = role as WorkbenchOverlayWidgetConfig["role"];
  if (contentHeight) overlayConfig.contentHeight = contentHeight;
  if (contentMaxHeight) overlayConfig.contentMaxHeight = contentMaxHeight;
  if (contentMinHeight) overlayConfig.contentMinHeight = contentMinHeight;
  if (contentWidth) overlayConfig.contentWidth = contentWidth;
  if (contentMaxWidth) overlayConfig.contentMaxWidth = contentMaxWidth;
  if (showHeader !== undefined) overlayConfig.showHeader = showHeader;
  return overlayConfig;
};

export const resolveOverlayDialogConfig = (placement: Pick<WorkbenchWidgetPlacement, "closable">, config: unknown) => {
  const closeable = placement.closable === true;
  const overlayConfig = resolveOverlayConfig(config);

  return {
    size: "xl",
    scrollBehavior: "inside",
    modal: true,
    preventScroll: true,
    trapFocus: true,
    ...overlayConfig,
    closeOnEscape: closeable && (overlayConfig.closeOnEscape ?? true),
    closeOnInteractOutside: closeable && (overlayConfig.closeOnInteractOutside ?? true),
  } satisfies WorkbenchOverlayWidgetConfig;
};
