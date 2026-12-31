import { ExampleAppFrame, Region } from "../apps/example-app-frame";
import { defaultPlans, plannedTargets } from "./data";
import { Planetarium } from "./planetarium";

const targets = plannedTargets({ plans: defaultPlans });

export const NightSky = () => (
  <ExampleAppFrame name="observatory" gridTemplateAreas={'"main"'}>
    {() => (
      <Region area="main">
        <Planetarium targets={targets} onSelect={() => {}} onCapture={async () => {}} onStart={async () => {}} />
      </Region>
    )}
  </ExampleAppFrame>
);
