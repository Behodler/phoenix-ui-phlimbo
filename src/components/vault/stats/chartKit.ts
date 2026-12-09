import { useEffect, useRef, useState } from 'react';

/** Shared geometry for the Stats tab's hand-rolled SVG charts. */
export const H = 240;
export const PAD = { top: 12, right: 12, bottom: 26, left: 52 };
export const PLOT_H = H - PAD.top - PAD.bottom;

/** Default drawing width before the wrapper has been measured, and the narrowest it will draw. */
export const DEFAULT_W = 640;
export const MIN_W = 280;

export const DAY_MS = 86_400_000;

/** Midnight UTC of a `YYYY-MM-DD` date, in ms. */
export const dayTs = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Evenly spaced date ticks: first-of-month for long ranges, whole weeks for short ones. */
export function timeTicks(first: string, last: string, maxTicks: number): string[] {
  const t0 = dayTs(first);
  const t1 = dayTs(last);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  let ticks: string[] = [];
  if (t1 - t0 > 75 * DAY_MS) {
    const d = new Date(t0);
    let m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (d.getUTCDate() === 1 ? 0 : 1), 1)).getTime();
    while (m <= t1) {
      ticks.push(iso(m));
      const n = new Date(m);
      m = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
    }
  } else {
    for (let t = t0; t <= t1; t += 7 * DAY_MS) ticks.push(iso(t));
  }
  if (ticks.length > maxTicks) {
    const every = Math.ceil(ticks.length / maxTicks);
    ticks = ticks.filter((_, i) => i % every === 0);
  }
  return ticks;
}

/**
 * Measures the chart wrapper so the SVG draws in real pixels and the axis labels stay readable
 * on a phone. jsdom has no ResizeObserver, so tests keep the default width.
 */
export function useChartWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_W);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(MIN_W, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}
