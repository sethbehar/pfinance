/** US equity regular session in America/New_York (holidays not modelled). */
function etParts(now: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const parts = Object.fromEntries(f.formatToParts(now).map((p) => [p.type, p.value]));
  return { weekday: parts.weekday as string, minutes: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

export function isMarketOpen(now = new Date()): boolean {
  const { weekday, minutes } = etParts(now);
  if (weekday === "Sat" || weekday === "Sun") return false;
  return minutes >= 9 * 60 + 30 && minutes < 16 * 60;
}

/** Prices are stale if >15 min old during market hours, or older than the last close otherwise. */
export function pricesStale(lastFetch: Date | null, now = new Date()): boolean {
  if (!lastFetch) return true;
  const ageMin = (now.getTime() - lastFetch.getTime()) / 60_000;
  if (isMarketOpen(now)) return ageMin > 15;
  // Outside the session: stale only if fetched before the most recent session ended.
  return lastFetch.getTime() < lastSessionEnd(now).getTime();
}

/** Approximate end of the most recent regular session (15-minute resolution). */
export function lastSessionEnd(now = new Date()): Date {
  const step = 15 * 60_000;
  let t = new Date(Math.floor(now.getTime() / step) * step);
  for (let i = 0; i < 4 * 24 * 4 && !isMarketOpen(t); i++) t = new Date(t.getTime() - step);
  return new Date(t.getTime() + step);
}
