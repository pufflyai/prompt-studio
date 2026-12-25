import { Box, Grid, type GridProps } from "@chakra-ui/react";
import type { GuestHost, PageParamValue, ResourceRef } from "@pstdio/sdk/extensions";
import {
  createThemePreferenceFromVsCodeTheme,
  ThemePreferenceProvider,
  UiScopeProvider,
  UiScopeRoot,
  type VsCodeColorTheme,
} from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import boombox from "../../themes/boombox.json";
import kiln from "../../themes/kiln.json";
import marmalade from "../../themes/marmalade.json";
import observatory from "../../themes/observatory.json";
import pigeon from "../../themes/pigeon.json";
import scribble from "../../themes/scribble.json";
import zipline from "../../themes/zipline.json";
import { type ExampleHost, type ExampleViewInput, ViewContext } from "../view-context";

const themes = { boombox, kiln, marmalade, observatory, pigeon, scribble, zipline };
const storage = { getItem: () => null, setItem: () => {} };

/**
 * A Canvas-only host. Page selection works inside the frame so rows and tabs stay interactive;
 * host navigation does nothing, and commands are unavailable because frames never save records.
 */
const createCanvasHost = (selection?: string): ExampleHost => {
  let params: Record<string, PageParamValue> = selection ? { selection } : {};
  const listeners = new Set<() => void>();
  const bridge = {
    extensionId: "pstdio.extension-lab",
    call: () => Promise.reject(new Error("Commands are not available in Canvas.")),
  } as unknown as GuestHost;
  return {
    bridge,
    navigate: async () => undefined,
    page: {
      location: () => undefined,
      params: <T,>() => params as T,
      subscribe: (listener) => {
        listeners.add(listener as () => void);
        return () => listeners.delete(listener as () => void);
      },
      updateParams: async (changes) => {
        params = Object.fromEntries(
          Object.entries({ ...params, ...changes }).filter(
            (entry): entry is [string, PageParamValue] => entry[1] !== null,
          ),
        );
        for (const listener of listeners) listener();
        return { page: { kind: "page", id: "canvas" }, params };
      },
    },
  };
};

interface ExampleAppFrameProps extends Omit<GridProps, "children" | "resource"> {
  name: keyof typeof themes;
  selection?: string;
  resource?: ResourceRef;
  children(input: ExampleViewInput): ReactNode;
}

/** Lays out an example's real views with its own theme and sample data, as the host would. */
export const ExampleAppFrame = (props: ExampleAppFrameProps) => {
  const { name, selection, resource, children, ...grid } = props;
  const [input] = useState<ExampleViewInput>(() => ({ host: createCanvasHost(selection), resource }));
  const [theme] = useState(() =>
    createThemePreferenceFromVsCodeTheme({
      id: `pstdio.extension-lab.${name}`,
      mode: name === "scribble" || name === "pigeon" ? "light" : "dark",
      theme: themes[name] as VsCodeColorTheme,
    }),
  );
  // A UI scope gives the frame its own theme surface; without it the preview's theme wins.
  return (
    <UiScopeProvider active>
      <ThemePreferenceProvider initialPreference={theme.id} themePreferences={[theme]} storage={storage}>
        <UiScopeRoot>
          <ViewContext value={input}>
            <Grid w="1200px" h="810px" gap="1" p="1" bg="bg.subtle" color="fg" overflow="hidden" {...grid}>
              {children(input)}
            </Grid>
          </ViewContext>
        </UiScopeRoot>
      </ThemePreferenceProvider>
    </UiScopeProvider>
  );
};

/** One host region: a bordered panel that clips its view. */
export const Region = (props: { area: string; bg?: string; children: ReactNode }) => (
  <Box
    gridArea={props.area}
    minW="0"
    minH="0"
    overflow="hidden"
    borderWidth="1px"
    borderColor="border.subtle"
    borderRadius="sm"
    bg={props.bg ?? "bg"}
  >
    {props.children}
  </Box>
);
