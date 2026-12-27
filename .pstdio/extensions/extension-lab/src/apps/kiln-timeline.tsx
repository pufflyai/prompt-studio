import { Box } from "@chakra-ui/react";
import { KeyframeTimeline, type KeyframeTrack } from "@pstdio/ui/keyframe-timeline";
import { useState } from "react";
import { useExampleStore } from "../example-store";
import { type ExampleHost, usePageSelection } from "../view-context";
import { kilnFrameCount, kilnFrameRate, kilnFrameTime, kilnTimeFrame } from "./kiln-animation";
import { kilnObjects } from "./kiln-data";
import { selectedKilnObject } from "./kiln-edits";
import { kilnStore } from "./kiln-state";
import { applyKilnTracks, kilnTracks } from "./kiln-tracks";

export const KilnTimeline = (props: { host: ExampleHost }) => {
  const { host } = props;
  const state = useExampleStore(kilnStore);
  const [shown, setShown] = useState<KeyframeTrack[]>([]);
  const [keyframeId, setKeyframeId] = useState("");
  const selected = selectedKilnObject(usePageSelection(host));
  const tracks = kilnTracks(state, shown);
  const select = (id: string) => {
    if (id !== selected.id) void host.page.updateParams({ selection: id });
  };
  return (
    <Box
      h="full"
      maxH="full"
      onClick={(event) => {
        // The timeline reports a chosen key but not a chosen track label, so read the label here.
        const label = event.target instanceof Element ? event.target.closest("button[aria-pressed]") : null;
        const object = kilnObjects.find((item) => item.name === label?.textContent);
        if (object) select(object.id);
      }}
    >
      <KeyframeTimeline
        label="Dope sheet"
        tracks={tracks}
        duration={kilnFrameTime(kilnFrameCount)}
        framesPerSecond={kilnFrameRate}
        timeUnit="frames"
        currentTime={kilnFrameTime(state.frame)}
        playing={state.playing}
        onPlayingChange={(playing) =>
          kilnStore.setState({ frame: state.frame, playing, playbackStartedAt: Date.now() })
        }
        onTimeChange={(time) => kilnStore.setState({ frame: kilnTimeFrame(time), playing: false })}
        selection={{ trackId: selected.id, keyframeId }}
        onSelectionChange={(next) => {
          setKeyframeId(next?.keyframeId ?? "");
          if (next) select(next.trackId);
        }}
        onTracksChange={(next) => {
          const edited = applyKilnTracks(state, tracks, next);
          if (!edited) return;
          setShown(next);
          kilnStore.setState((current) => ({ ...current, objects: edited.objects }));
        }}
      />
    </Box>
  );
};
