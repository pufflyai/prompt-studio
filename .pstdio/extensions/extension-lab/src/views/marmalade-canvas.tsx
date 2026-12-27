import { useEffect } from "react";
import { MarmaladeCanvas } from "../apps/marmalade/marmalade-canvas";
import { linkMarmaladeProperties } from "../apps/marmalade/marmalade-properties-link";
import { marmaladeStore } from "../apps/marmalade/marmalade-store";
import { createExampleView } from "../create-view";
import type { ExampleViewInput } from "../view-context";

const LinkedCanvas = ({ input }: { input: ExampleViewInput }) => {
  const { bridge } = input.host;
  useEffect(() => linkMarmaladeProperties(bridge), [bridge]);
  return <MarmaladeCanvas />;
};
export default createExampleView(LinkedCanvas, marmaladeStore);
