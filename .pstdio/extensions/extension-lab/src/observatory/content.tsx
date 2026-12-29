import type { DefinedView } from "@pstdio/sdk/extensions";
import { Action, Include, Panel } from "@pstdio/sdk/extensions/components";
import { startNext } from "./commands";

/**
 * The frame every Observatory page shares. The same function stands beside a native board, a native table
 * and an isolated React view, because none of them needs to know which panels surround it.
 */
export const nightFrame = ({ left, right }: { left: DefinedView; right?: DefinedView }) => (
  <>
    <Panel id="left" side="left" defaultOpen size={{ defaultPx: 232, minPx: 180, maxPx: 360 }}>
      <Include view={left} />
    </Panel>
    <Action subject="view" command={startNext.ref} icon="skip-forward" />
    {right && (
      <Panel id="right" side="right" defaultOpen size={{ defaultPx: 272, minPx: 220, maxPx: 480 }}>
        <Include view={right} />
      </Panel>
    )}
  </>
);
