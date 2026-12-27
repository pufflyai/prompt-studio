import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Action, Filters, Panel, renderView, Spacer, Views } from "@pstdio/sdk/extensions/components";
import { commands } from "./commands";
import { openSettings } from "./views/navigation";

export const renderThread = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="thread-summary" view={view} side="right" />
      {body}
    </>
  ));
export const renderSettings = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="settings-sections" view={view} side="left" />
      {body}
    </>
  ));
/** Every Social radar tab leads to Settings, which opens as a tab beside it. */
export const renderAnalysis = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Spacer />
      <Action subject="view" command={openSettings.ref} icon="settings" />
      {body}
    </>
  ));
export const renderThreads = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Views />
      <Spacer />
      <Filters />
      <Action subject="view" command={openSettings.ref} icon="settings" />
      {body}
    </>
  ));
export const renderRuns = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Spacer />
      <Action subject="view" command={commands["start-research"].ref} icon="play" />
      <Action subject="view" command={openSettings.ref} icon="settings" />
      {body}
    </>
  ));
