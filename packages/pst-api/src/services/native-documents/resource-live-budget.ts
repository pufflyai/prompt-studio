// All rooms share a relay limit. Four events can use it in a second, leaving
// eight publications for state and departures even during an event burst.
export const createLiveBudget = () => {
  let remaining = 12;
  let events = 0;
  let refill = Date.now();
  const replenish = () => {
    const now = Date.now();
    if (now - refill >= 1000) {
      remaining = 12;
      events = 0;
      refill = now;
    }
  };
  const take = () => {
    replenish();
    if (!remaining) return false;
    remaining--;
    return true;
  };
  const takeEvent = () => {
    replenish();
    if (events >= 4) return false;
    events++;
    return true;
  };
  return { take, takeEvent };
};
