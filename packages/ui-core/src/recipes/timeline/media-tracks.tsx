import { createSpans, definePrimitive, type Span, type SpansDraft } from "@ui-sdk/core";
import { createParts, usePart, usePrimitive } from "@ui-sdk/react/primitive";
import { Fragment } from "react";

export interface MediaTrack {
  id: string;
  label: string;
  kind: "video" | "title" | "audio";
}

/** Start (inclusive) and end (exclusive) are measured in frames. */
export interface MediaClip extends Span {
  label: string;
  waveform?: readonly number[];
}

export function timecode(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps);
  return [Math.floor(seconds / 60), seconds % 60, frame % fps].map((part) => String(part).padStart(2, "0")).join(":");
}

interface TracksProps {
  durationFrames: number;
  fps: number;
  tracks: readonly MediaTrack[];
  clips: readonly MediaClip[];
  onClipsChange?: (clips: MediaClip[]) => void;
}

const reel = definePrimitive({
  name: "media-reel",
  options: { clips: "value", tracks: "value", fps: "number", durationFrames: "number", onClipsChange: "callback" },
  state: (options: TracksProps) => ({ clips: options.clips, draft: null as SpansDraft<MediaClip> | null }),
  sync: (options) => ({ clips: options.clips }),
  api: (context) => {
    const spans = createSpans<ReturnType<typeof context.store.get>, MediaClip>(context, {
      key: "clips",
      draft: "draft",
      axis: "x",
      overlap: false,
      tracks: () => context.options().tracks.map((track) => track.id),
      max: () => context.options().durationFrames,
      disabled: () => !context.options().onClipsChange,
      label: (clip) => clip.label,
      set: (clips) => {
        const change = context.options().onClipsChange;
        if (!change) return false;
        change(clips);
        return true;
      },
    });
    return { spans };
  },
  slots: (slot) => ({
    root: slot({ state: (state, { api }) => ({ clips: api.spans.spans(state) }) }),
    track: slot<{ value: string }>({
      props: { value: "string" },
      bind: (el, { api, key }) => api.spans.bindTrack(el, key),
    }),
    clip: slot<{ value: string }>({
      props: { value: "string" },
      bind: (el, { api, key }) => api.spans.bindSpan(el, key),
      attrs: (state, { api, key }) => api.spans.spanAttrs(state, key),
      on: {
        pointerdown: (event, { api, key }) => api.spans.spanPointerdown(event, key),
        keydown: (event, { api, key }) => api.spans.keydown(event, key),
      },
    }),
  }),
});

const parts = createParts(reel, { root: "div", track: "div", clip: "div" });

export function MediaTracks({
  hidden,
  toggleTrack,
  frame,
  ...props
}: TracksProps & {
  hidden: ReadonlySet<string>;
  toggleTrack: (id: string) => void;
  frame: number;
}) {
  const handle = usePrimitive(reel, props);
  return usePart(
    handle,
    "root",
    {},
    {
      className: "pstdio-media-tracks",
      children: ({ clips }) => (
        <>
          {props.tracks.map((track) => (
            <Fragment key={track.id}>
              <button
                type="button"
                className="pstdio-media-track-toggle"
                aria-label={`Hide ${track.label}`}
                aria-pressed={hidden.has(track.id)}
                onClick={() => toggleTrack(track.id)}
              >
                {track.label}
              </button>
              <parts.Track
                value={track.id}
                className="pstdio-media-lane"
                role="group"
                aria-label={track.label}
                data-hidden={hidden.has(track.id) || undefined}
                data-kind={track.kind}
              >
                {clips
                  .filter((clip) => clip.track === track.id)
                  .map((clip) => (
                    <parts.Clip
                      key={clip.id}
                      value={clip.id}
                      className="pstdio-media-clip"
                      tabIndex={0}
                      aria-label={`${clip.label}, ${timecode(clip.start, props.fps)} to ${timecode(clip.end, props.fps)}`}
                      style={{
                        insetInlineStart: `${(100 * clip.start) / props.durationFrames}%`,
                        inlineSize: `${(100 * (clip.end - clip.start)) / props.durationFrames}%`,
                      }}
                    >
                      {track.kind === "audio" && clip.waveform && (
                        <span className="pstdio-media-waveform" aria-hidden="true">
                          {clip.waveform.map((sample, index) => (
                            <i key={index} style={{ height: `${Math.min(1, Math.max(0, sample)) * 100}%` }} />
                          ))}
                        </span>
                      )}
                      <span className="pstdio-media-clip-label" title={clip.label}>
                        {clip.label}
                      </span>
                    </parts.Clip>
                  ))}
              </parts.Track>
            </Fragment>
          ))}
          <div className="pstdio-media-cursor-lane" aria-hidden="true">
            <i style={{ insetInlineStart: `${(100 * frame) / Math.max(1, props.durationFrames - 1)}%` }} />
          </div>
        </>
      ),
    },
  );
}
