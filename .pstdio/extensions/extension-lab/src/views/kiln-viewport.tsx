import { useEffect } from "react";
import { linkKilnInspector } from "../apps/kiln-inspector-link";
import { kilnStore } from "../apps/kiln-state";
import { KilnViewport } from "../apps/kiln-viewport";
import { createExampleView } from "../create-view";
import type { ExampleViewInput } from "../view-context";

const LinkedViewport = ({ input }: { input: ExampleViewInput }) => {
  useEffect(() => linkKilnInspector(input.host), [input.host]);
  return <KilnViewport input={input} />;
};
export default createExampleView(LinkedViewport, kilnStore);
