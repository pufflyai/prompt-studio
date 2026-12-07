import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/styles.css";
import "./studio.css";
import type { CanvasTheme } from "@pstdio/canvas";
import {
  Button,
  IconButton,
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@pstdio/ui-core/components";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { resolveTheme } from "@pstdio/ui-core/theme";
import { Panel, WorkbenchViewport } from "@pstdio/ui-core/workbench";
import type { LucideIcon } from "lucide-react";
import { type ReactNode, useLayoutEffect } from "react";
import { resolveGalleryTheme } from "../gallery-theme";

const palettes = {
  Boombox: ["dark", "#121510", "#1a1e17", "#e7ebd8", "#c5e85b"],
  Kiln: ["dark", "#22252a", "#292d32", "#eceef0", "#f7b279"],
  Marmalade: ["dark", "#1a2228", "#252f36", "#e8eeed", "#81cbbf"],
  Pigeon: ["light", "#fdfcf9", "#f4f3ec", "#262c2b", "#286455"],
  Scribble: ["light", "#fcfaf4", "#f3eee1", "#3b372d", "#866747"],
  Zipline: ["dark", "#181921", "#20212c", "#e9e9f2", "#ac9bff"],
} as const;
export type StudioName = keyof typeof palettes;
export const Studio = ({ name, theme, children }: { name: StudioName; theme: CanvasTheme; children: ReactNode }) => {
  useLayoutEffect(() => {
    const [mode, bg, surface, fg, accent] = palettes[name];
    const appearance =
      theme.id === `showcase.${name.toLowerCase()}`
        ? resolveTheme(
            {
              colors: {
                "editor.background": bg,
                "editor.foreground": fg,
                "sideBar.background": surface,
                "panel.background": surface,
                "editorWidget.background": surface,
                focusBorder: accent,
                "button.background": accent,
                "button.foreground": mode === "dark" ? bg : "#ffffff",
              },
            },
            mode,
          )
        : resolveGalleryTheme(theme);
    applyTheme(document.documentElement, appearance);
  }, [name, theme]);
  const Surface = name === "Marmalade" ? WorkbenchViewport : "main";
  return (
    <Surface className="studio" data-studio={name} aria-label={`${name} workspace`}>
      {children}
    </Surface>
  );
};
export const Bar = ({ icon: Icon, name, children }: { icon: LucideIcon; name: string; children?: ReactNode }) => (
  <div className="studio-bar">
    <Icon size={16} />
    <strong>{name}</strong>
    {children}
  </div>
);
export const Pane = ({ title, header, children }: { title: string; header?: ReactNode; children: ReactNode }) => (
  <Panel aria-label={title} header={header}>
    <div className="studio-scroll">{children}</div>
  </Panel>
);
export const Tool = ({
  label,
  icon: Icon,
  onClick,
  pressed,
  disabled,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
}) => (
  <IconButton aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick} data-variant="ghost">
    <Icon size={16} />
  </IconButton>
);
export const NavItem = ({
  icon: Icon,
  children,
  active,
  onClick,
  count,
}: {
  icon: LucideIcon;
  children: ReactNode;
  active?: boolean;
  onClick: () => void;
  count?: number;
}) => (
  <Button className="studio-nav-item" data-variant="ghost" aria-pressed={active} onClick={onClick}>
    <Icon size={15} />
    <span>{children}</span>
    {count !== undefined && <small>{count}</small>}
  </Button>
);
export const Scrubber = ({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) => (
  <Slider
    className="studio-scrubber"
    value={value}
    min={min}
    max={max}
    step={1}
    onValueChange={(position) => {
      if (typeof position === "number") onChange(position);
    }}
  >
    <SliderControl>
      <SliderTrack>
        <SliderIndicator />
        <SliderThumb aria-label={label} />
      </SliderTrack>
    </SliderControl>
  </Slider>
);
