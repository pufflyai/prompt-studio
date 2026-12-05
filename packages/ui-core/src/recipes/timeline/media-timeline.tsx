import { Slider, SliderControl, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { Pause, Play, SkipBack } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "../../components/icon-button";
import { type MediaClip, type MediaTrack, MediaTracks, timecode } from "./media-tracks";

export interface MediaTimelineProps {
  title: string;
  fps: number;
  durationFrames: number;
  initialFrame?: number;
  tracks: readonly MediaTrack[];
  clips: readonly MediaClip[];
  onClipsChange?: (clips: MediaClip[]) => void;
}

function FrameRuler({
  frame,
  duration,
  fps,
  seek,
}: {
  frame: number;
  duration: number;
  fps: number;
  seek: (value: number) => void;
}) {
  const step = Math.max(1, Math.round(duration / fps / 10)) * fps;
  return (
    <div className="pstdio-media-ruler">
      <Slider value={frame} min={0} max={Math.max(1, duration - 1)} step={1} onValueChange={seek}>
        <SliderControl>
          <div className="pstdio-media-ticks" aria-hidden="true">
            {Array.from({ length: Math.ceil(duration / step) }, (_, i) => (
              <i key={i} style={{ insetInlineStart: `${(100 * i * step) / duration}%` }}>
                {i % 2 === 0 && <span>{(i * step) / fps}s</span>}
              </i>
            ))}
          </div>
          <SliderTrack>
            <SliderThumb aria-label="Playhead" />
          </SliderTrack>
        </SliderControl>
      </Slider>
    </div>
  );
}

export function MediaTimeline({
  title,
  fps,
  durationFrames,
  initialFrame = 0,
  tracks,
  clips,
  onClipsChange,
}: MediaTimelineProps) {
  const rate = Math.max(1, Math.round(fps));
  const duration = Math.max(1, Math.round(durationFrames));
  const [cursor, setCursor] = useState(initialFrame);
  const frame = Math.min(duration - 1, Math.max(0, Math.round(cursor)));
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [playback, setPlayback] = useState<{ start: number; at: number } | null>(null);
  useEffect(() => {
    if (!playback) return;
    let animation = 0;
    const advance = (now: number) => {
      const elapsed = Math.floor((Math.max(0, now - playback.at) * rate) / 1000);
      setCursor((playback.start + elapsed) % duration);
      animation = requestAnimationFrame(advance);
    };
    animation = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(animation);
  }, [playback, duration, rate]);

  const seek = (value: number) => {
    const next = Math.min(duration - 1, value);
    setCursor(next);
    if (playback) setPlayback({ start: next, at: performance.now() });
  };
  const visible = clips.filter((clip) => !hidden.has(clip.track) && clip.start <= frame && frame < clip.end);
  const activeClip = (kind: MediaTrack["kind"]) =>
    visible.find((clip) => tracks.some((track) => track.id === clip.track && track.kind === kind));
  const shot = activeClip("video");
  const overlay = activeClip("title");
  const stamp = timecode(frame, rate);

  return (
    <section aria-label={title} className="pstdio-media-timeline pstdio-schedule-poster">
      <header className="pstdio-media-header">
        <h1 className="pstdio-schedule-heading">{title}.</h1>
        <span>{stamp}</span>
      </header>
      <div className="pstdio-media-body">
        <figure className="pstdio-media-preview" aria-label="Video preview" data-empty={!shot || undefined}>
          <small>{stamp}</small>
          <strong>{shot ? `${shot.label}.` : "No signal"}</strong>
          {overlay && <span>{overlay.label}</span>}
        </figure>
        <div className="pstdio-media-editor">
          <div className="pstdio-media-transport">
            <IconButton aria-label="Back to start" onClick={() => seek(0)}>
              <SkipBack />
            </IconButton>
            <IconButton
              aria-label={playback ? "Pause" : "Play"}
              aria-pressed={!!playback}
              onClick={() => setPlayback(playback ? null : { start: frame, at: performance.now() })}
            >
              {playback ? <Pause /> : <Play />}
            </IconButton>
            <span>
              {clips.length} clips · {rate} fps
            </span>
          </div>
          <FrameRuler frame={frame} duration={duration} fps={rate} seek={seek} />
          <MediaTracks
            tracks={tracks}
            clips={clips}
            fps={rate}
            durationFrames={duration}
            onClipsChange={onClipsChange}
            hidden={hidden}
            frame={frame}
            toggleTrack={(id) =>
              setHidden((previous) => {
                const next = new Set(previous);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        </div>
      </div>
    </section>
  );
}
