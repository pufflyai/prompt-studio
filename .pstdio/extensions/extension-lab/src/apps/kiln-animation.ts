export const kilnFrameCount = 120;
export const kilnFrameRate = 24;

// As in Blender, the ruler starts at 0 and the animation at frame 1.
export const kilnFrameTime = (frame: number) => frame / kilnFrameRate;
export const kilnTimeFrame = (time: number) => Math.max(1, Math.round(time * kilnFrameRate));

export const sampleKilnPlayback = (
  state: { frame: number; playing: boolean; playbackStartedAt: number },
  now: number,
) => {
  if (!state.playing) return state.frame;
  // The command that starts playback can run on another computer, whose clock may be slightly ahead.
  const elapsed = Math.max(0, Math.floor(((now - state.playbackStartedAt) * kilnFrameRate) / 1000));
  return ((state.frame - 1 + elapsed) % kilnFrameCount) + 1;
};
