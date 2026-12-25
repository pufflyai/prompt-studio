import type { ReactViewProps } from "@pstdio/sdk/extensions/react";
import { ExampleRoot } from "../create-view";
import type { ExampleProps } from "../view-context";
import { DocumentCanvas } from "./scribble";
import { scribbleStore } from "./scribble-store";

export const ScribbleDocument = (view: ReactViewProps<ExampleProps>) => (
  <ExampleRoot {...view} Component={DocumentCanvas} store={scribbleStore} />
);
