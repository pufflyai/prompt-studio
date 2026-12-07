import { useEffect, useEffectEvent, useRef, useState } from "react";
import { boomboxTracks } from "./boombox-data";

export const clockTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;
const durations = boomboxTracks.map(({ duration }) => {
  const [minutes, seconds] = duration.split(":").map(Number);
  return minutes * 60 + seconds;
});

// Each studio recording is an original, locally synthesized eight-bar loop.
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
export const useRecordPlayer = (nextTrack: (current: number) => number) => {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const ctx = useRef<AudioContext | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const cache = useRef(new Map<number, AudioBuffer>());
  const offset = useRef(0);
  const origin = useRef(0);
  const stop = () => {
    source.current?.stop();
    source.current?.disconnect();
    source.current = null;
  };
  const play = (next: number, position = 0) => {
    stop();
    const context = ctx.current ?? new AudioContext();
    ctx.current = context;
    void context.resume();
    const node = context.createBufferSource();
    const buffer = cache.current.get(next) ?? recording(context, next);
    cache.current.set(next, buffer);
    node.buffer = buffer;
    node.loop = true;
    node.connect(context.destination);
    node.start(0, position % buffer.duration);
    source.current = node;
    offset.current = position;
    origin.current = context.currentTime;
    setIndex(next);
    setElapsed(position);
    setPlaying(true);
  };
  const pause = () => {
    offset.current += (ctx.current?.currentTime ?? origin.current) - origin.current;
    stop();
    setElapsed(offset.current);
    setPlaying(false);
  };
  const seek = (value: number) => {
    if (playing) play(index, value);
    else {
      offset.current = value;
      setElapsed(value);
    }
  };
  const advance = useEffectEvent(() => play(nextTrack(index)));
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const seconds = offset.current + (ctx.current?.currentTime ?? origin.current) - origin.current;
      if (seconds >= durations[index]) advance();
      else setElapsed(seconds);
    }, 250);
    return () => clearInterval(id);
  }, [playing, index]);
  useEffect(
    () => () => {
      source.current?.stop();
      if (ctx.current) void ctx.current.close();
    },
    [],
  );
  return {
    index,
    playing,
    elapsed,
    duration: durations[index],
    play,
    seek,
    toggle: () => (playing ? pause() : play(index, offset.current)),
  };
};
