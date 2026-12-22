import { describe, expect, it } from 'vitest';
import { MILESTONES, MARKER_GAP, layoutMarkers } from './milestones';

const DAY = 86_400_000;
const xAt = (pxPerDay: number) => (d: string) => ((Date.parse(d) - Date.parse('2026-05-03')) / DAY) * pxPerDay;

describe('milestones', () => {
  it('are in date order with unique ids', () => {
    const dates = MILESTONES.map((m) => m.date);
    expect(dates).toEqual([...dates].sort());
    expect(new Set(MILESTONES.map((m) => m.id)).size).toBe(MILESTONES.length);
  });

  it('never overlap within a row, even at phone width', () => {
    for (const scale of [1, 3, 30]) {
      const placed = layoutMarkers(MILESTONES, xAt(scale));
      for (const a of placed) {
        for (const b of placed) {
          if (a !== b && a.row === b.row) expect(Math.abs(a.cx - b.cx)).toBeGreaterThanOrEqual(MARKER_GAP);
        }
      }
    }
    expect(layoutMarkers(MILESTONES, xAt(30)).every((m) => m.row === 0)).toBe(true);
  });

  it('keep their number when only some are shown', () => {
    expect(layoutMarkers(MILESTONES.slice(2), xAt(3))[0].number).toBe(3);
  });
});
