import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { captureFrame, skipTarget, startNext, startTarget } from "./commands";
import { targetKind } from "./refs";

/**
 * The frame every Observatory page shares. The same function wraps a native board, a native table
 * and an isolated React view, because none of them needs to know which panels surround it.
 */
export const renderNight = <View extends ViewContribution>(
  view: View,
  { left, right }: { left: ViewRef; right?: ViewRef },
) =>
  renderView(view, (body) => (
    <>
      <Panel id="left" view={left} side="left" defaultOpen size={{ defaultPx: 232, minPx: 180, maxPx: 360 }} />
      <Action subject="view" command={startNext.ref} icon="skip-forward" />
      {right && (
        <Panel id="right" view={right} side="right" defaultOpen size={{ defaultPx: 272, minPx: 220, maxPx: 480 }} />
      )}
      {body}
    </>
  ));

/** Actions belong to the target, so every row and card that represents one has them in its menu. */
export const renderTarget = <View extends ViewContribution>(view: View) =>
  renderView(view, (body) => (
    <>
      <Action
        subject={targetKind}
        command={startTarget.ref}
        icon="play"
        disabledWhen={{ metadata: { status: "imaging" } }}
        disabledReason="The telescope is already on this one."
      />
      <Action
        subject={targetKind}
        command={captureFrame.ref}
        icon="aperture"
        when={{ metadata: { status: "imaging" } }}
      />
      <Action subject={targetKind} command={skipTarget.ref} icon="cloud" when={{ metadata: { status: "queued" } }} />
      {body}
    </>
  ));
