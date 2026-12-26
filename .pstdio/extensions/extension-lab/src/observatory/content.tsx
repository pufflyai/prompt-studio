import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Action, Live, NavigationAction, Panel, renderView, Section } from "@pstdio/sdk/extensions/components";
import { examplesChanged } from "../state-events";
import { captureFrame, readTargets, skipTarget, startNext, startTarget } from "./commands";
import { photoCount } from "./data";
import { observatoryPages, showTarget, targetKind } from "./refs";

const pages = [
  { id: "tonight", label: "Sky", icon: "moon-star" },
  { id: "plan", label: "Plan", icon: "columns-3" },
  { id: "log", label: "Log", icon: "table" },
] as const;

/**
 * The frame every Observatory page shares. The same function wraps a native board, a native table
 * and an isolated React view, because none of them needs to know which controls surround it.
 */
export const renderNight = <View extends ViewContribution>(
  view: View,
  { current, left, right }: { current: (typeof pages)[number]["id"]; left?: ViewRef; right?: ViewRef },
) =>
  renderView(view, (body) => (
    <>
      {left && (
        <Panel id="left" view={left} side="left" defaultOpen size={{ defaultPx: 232, minPx: 180, maxPx: 360 }} />
      )}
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
                <Section id="now" label="Photographing now">
                  <NavigationAction
                    id="imaging"
                    icon="aperture"
                    iconColor="blue"
                    label={`Now: ${imaging.name}, ${photoCount(imaging)}`}
                    action={showTarget(imaging.id)}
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
