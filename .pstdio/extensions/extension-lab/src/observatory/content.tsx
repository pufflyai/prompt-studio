import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Action, Live, NavigationAction, Panel, renderView, Section } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { captureFrame, readTargets, skipTarget, startNext, startTarget } from "./commands";
import { observatoryPages, openTarget, targetKind } from "./refs";

const pages = [
  { id: "plan", label: "Plan", icon: "columns-3" },
  { id: "log", label: "Log", icon: "table" },
  { id: "sky", label: "Sky", icon: "telescope" },
] as const;

/**
 * The frame every Observatory page shares. The same function wraps a native board, a native table
 * and an isolated React view, because none of them needs to know which controls surround it.
 */
export const renderNight = <View extends ViewContribution>(
  view: View,
  { current, catalogue, notes }: { current?: (typeof pages)[number]["id"]; catalogue: ViewRef; notes: ViewRef },
) =>
  renderView(view, (body) => (
    <>
      <Panel id="catalogue" view={catalogue} side="left" />
      <Live refreshEvents={[examplesChanged]}>
        {async (ctx) => {
          const imaging = (await readTargets(ctx)).find((target) => target.status === "imaging");
          return (
            <>
              <Section id="pages" label="Observatory pages">
                {pages.map(({ id, label, icon }) => (
                  <NavigationAction
                    key={id}
                    id={id}
                    label={label}
                    icon={icon}
                    selected={id === current}
                    action={{ kind: "page", page: observatoryPages[id] }}
                  />
                ))}
              </Section>
              {imaging && (
                <Section id="now" label="Imaging now">
                  <NavigationAction
                    id="imaging"
                    icon="aperture"
                    iconColor="blue"
                    label={`${imaging.name}, ${imaging.frames} of ${imaging.goal}`}
                    action={openTarget(imaging, ctx)}
                  />
                </Section>
              )}
            </>
          );
        }}
      </Live>
      <Action subject="view" command={startNext.ref} icon="skip-forward">
        {({ label, icon }) => (
          <>
            {label}
            {icon}
          </>
        )}
      </Action>
      {body}
      <Panel id="notes" view={notes} side="right" />
    </>
  ));

/** Actions belong to the target. This view shows them, and so does every row that represents a target. */
export const renderTarget = <View extends ViewContribution>(view: View, exposure: ViewRef) =>
  renderView(view, (body) => (
    <>
      <Action
        subject={targetKind}
        command={startTarget.ref}
        icon="play"
        disabledWhen={{ metadata: { status: "imaging" } }}
        disabledReason="The telescope is already on this target."
      />
      <Action
        subject={targetKind}
        command={captureFrame.ref}
        icon="aperture"
        when={{ metadata: { status: "imaging" } }}
      />
      <Action subject={targetKind} command={skipTarget.ref} icon="cloud" when={{ metadata: { status: "queued" } }} />
      {body}
      <Panel id="exposure" view={exposure} side="right" defaultOpen />
    </>
  ));
