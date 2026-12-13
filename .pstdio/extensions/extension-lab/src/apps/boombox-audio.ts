import { type RefObject, useEffect, useEffectEvent, useRef, useState } from "react";
import { boomboxTracks } from "./boombox-data";

export const clockTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;
export const trackSeconds = (duration: string) => {
  const [minutes, seconds] = duration.split(":").map(Number);
  return minutes * 60 + seconds;
};

// Ported from #2799: original, locally synthesized eight-bar recordings.
const recording = (context: AudioContext, index: number) => {
  const beat = 60 / (84 + index * 6);
  const rate = 22050;
  const buffer = context.createBuffer(1, Math.round(32 * beat * rate), rate);
  const data = buffer.getChannelData(0);
  const tones = [0, 7, 12, 3, 10, 7, 5, 14];
  for (let step = 0; step < 32; step++) {
    const start = Math.floor(step * beat * rate);
    const root = 130.81 * 2 ** (index / 12);
    const note = root * 2 ** (tones[(step + index) % tones.length] / 12);
    for (let i = 0; i < beat * rate && start + i < data.length; i++) {
      const t = i / rate;
      const envelope = Math.min(1, t * 32, (beat - t) * 32) * Math.exp(-4.5 * t);
      const pluck = Math.sin(2 * Math.PI * note * t) + 0.25 * Math.sin(4 * Math.PI * note * t);
      const bass = Math.sin(Math.PI * root * t) * (step % 4 === 0 ? 0.8 : 0.24);
      data[start + i] = 0.23 * envelope * (pluck + bass);
    }
  }
  return buffer;
};

const stopAudio = (source: RefObject<AudioBufferSourceNode | null>) => {
  source.current?.stop();
  source.current?.disconnect();
  source.current = null;
};

export const useBoomboxAudio = (
  id: string,
  restart: number,
  playing: boolean,
  onEnd: () => void,
  onBlocked: () => void,
) => {
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const context = useRef<AudioContext | null>(null);
  const activation = useRef<Promise<boolean> | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const offset = useRef(0);
  const origin = useRef(0);
  const active = useRef({ id, restart });
  const cache = useRef(new Map<string, AudioBuffer>());
  const duration = trackSeconds(boomboxTracks.find((track) => track.id === id)!.duration);
  const enable = () => {
    try {
      context.current ??= new AudioContext();
      setError("");
      const request = context.current.resume().then(
        () => true,
        () => false,
      );
      activation.current = request;
      void request.then((running) => {
        if (activation.current === request) activation.current = null;
        if (!running) setError("Audio is unavailable in this browser.");
      });
    } catch {
      setError("Audio is unavailable in this browser.");
    }
  };
  const start = (position: number) => {
    stopAudio(source);
    const audio = context.current;
    if (!audio || audio.state !== "running") return;
    const buffer =
      cache.current.get(id) ??
      recording(
        audio,
        boomboxTracks.findIndex((track) => track.id === id),
      );
    cache.current.set(id, buffer);
    const node = audio.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.connect(audio.destination);
    node.start(0, position % buffer.duration);
    source.current = node;
    offset.current = position;
    origin.current = audio.currentTime;
  };
  const startPlayback = useEffectEvent(start);
  const blocked = useEffectEvent(onBlocked);
  const ended = useEffectEvent(onEnd);
  useEffect(() => {
    if (active.current.id !== id || active.current.restart !== restart) {
      active.current = { id, restart };
      offset.current = 0;
      setElapsed(0);
    }
    if (!playing) return;
    const audio = context.current;
    const pending = activation.current;
    // Clicks in the playlist's sandbox cannot activate audio in the separate player.
    if (!audio || (audio.state !== "running" && !pending)) {
      setError(
        typeof AudioContext === "undefined"
          ? "Audio is unavailable in this browser."
          : "Select Play in the player to enable audio.",
      );
      blocked();
      return;
    }
    let cancelled = false;
    void Promise.resolve(pending).then(() => {
      if (cancelled) return;
      if (audio.state !== "running") {
        setError("Audio is unavailable in this browser.");
        blocked();
        return;
      }
      startPlayback(offset.current);
    });
    const timer = window.setInterval(() => {
      if (!source.current) return;
      const seconds = offset.current + audio.currentTime - origin.current;
      if (seconds >= duration) {
        stopAudio(source);
        offset.current = 0;
        setElapsed(0);
        ended();
      } else setElapsed(seconds);
    }, 250);
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (source.current) offset.current += audio.currentTime - origin.current;
      stopAudio(source);
    };
  }, [id, restart, playing, duration]);
  useEffect(
    () => () => {
      stopAudio(source);
      if (context.current) void context.current.close();
    },
    [],
  );
  return {
    elapsed,
    duration,
    error,
    enable,
    seek(value: number) {
      offset.current = Math.max(0, Math.min(duration - 1, value));
      setElapsed(offset.current);
      if (playing) start(offset.current);
    },
  };
};
