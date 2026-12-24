// Give the writer a head start so followers normally discover its published state
// before they upload the same pages. Another device can still take over if it exits.
export const compactionDelay = (uploaded: boolean, random: number) =>
  uploaded ? random * 5_000 : 5_000 + random * 25_000;
