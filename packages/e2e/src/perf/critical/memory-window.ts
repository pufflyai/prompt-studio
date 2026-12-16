type Sample = {
  at: number;
  total: number | null;
  rss: number | null;
  pss: number | null;
};

// A reading describes the interval until the next sample. Use the same portion
// of that interval for every counter, including both edges of the measurement.
export const memoryWindow = (samples: Sample[], start: number, end: number) => {
  let missingMs = 0;
  let coveredUntil = start;
  let maximumGapMs = 0;
  let native = 0;
  let measuredPeakBytes = 0;
  let rssPeakBytes = 0;
  let resident: number | null = 0;
  let proportional: number | null = 0;

  for (let index = 1; index < samples.length; index++) {
    const current = samples[index - 1]!;
    const next = samples[index]!;
    const duration = Math.min(next.at, end) - Math.max(current.at, start);
    if (duration <= 0) continue;
    missingMs += Math.max(0, current.at - coveredUntil);
    coveredUntil = Math.min(next.at, end);
    maximumGapMs = Math.max(maximumGapMs, next.at - current.at);
    if (current.total === null) {
      missingMs += duration;
      continue;
    }
    native += current.total * duration;
    measuredPeakBytes = Math.max(measuredPeakBytes, current.total);
    if (current.rss !== null) rssPeakBytes = Math.max(rssPeakBytes, current.rss);
    resident = current.rss === null || resident === null ? null : resident + current.rss * duration;
    proportional = current.pss === null || proportional === null ? null : proportional + current.pss * duration;
  }

  missingMs += Math.max(0, end - coveredUntil);
  const durationMs = Math.max(0, end - start - missingMs);
  const mean = (sum: number | null) => (sum !== null && durationMs > 0 && !missingMs ? sum / durationMs : null);
  return {
    measuredAt: start,
    measuredUntil: end,
    durationMs,
    missingMs,
    maximumGapMs,
    averageBytes: mean(native),
    measuredPeakBytes: missingMs || !durationMs ? null : measuredPeakBytes,
    rssPeakBytes: missingMs || !durationMs || resident === null ? null : rssPeakBytes,
    residentAverageBytes: mean(resident),
    proportionalAverageBytes: mean(proportional),
  };
};
