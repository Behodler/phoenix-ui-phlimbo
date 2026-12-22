import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UseYieldResult } from '../../../hooks/useYield';
import YieldEarnedCard from './YieldEarnedCard';
import { cumulativeWeeks, summarizeYield } from './yieldFormat';
import { yieldTestDoc } from './yieldTestDoc';

const mockUseYield = vi.fn<() => UseYieldResult>();
vi.mock('../../../hooks/useYield', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useYield')>();
  return { ...actual, useYield: () => mockUseYield() };
});

const KEYS = ['USDC', 'USDe', 'DOLA'];

describe('yield totals', () => {
  it('accumulates each strategy and never mutates the weeks', () => {
    const { weeks } = yieldTestDoc();
    const run = cumulativeWeeks(weeks, KEYS);
    expect(run[0].total).toBe(60);
    expect(run[1].total).toBe(60 + 64);
    expect(run[11].total).toBeCloseTo(weeks.reduce((a, w) => a + w.total, 0));
    expect(weeks[1].total).toBe(64);
  });

  it('skips the provisional week when picking the last full one', () => {
    const { weeks } = yieldTestDoc();
    const s = summarizeYield(weeks, KEYS)!;
    expect(s.lastFull).toBe(weeks[10]);
    expect(s.previousFull).toBe(weeks[9]);
    expect(summarizeYield([], KEYS)).toBeNull();
  });
});

describe('YieldEarnedCard', () => {
  beforeEach(() => mockUseYield.mockReset());

  it('shows the running total and last full week, and switches to the weekly chart', async () => {
    mockUseYield.mockReturnValue({ data: yieldTestDoc(), isLoading: false, isUnavailable: false });
    render(<YieldEarnedCard />);
    expect(screen.getByTestId('yield-total').textContent).toBe('$1,184');
    expect(screen.getByTestId('yield-last-week').textContent).toBe('$130');
    expect(screen.getByRole('img', { name: /total gross yield/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Weekly' }));
    expect(screen.getByRole('img', { name: /weekly gross yield/i })).toBeInTheDocument();
  });

  it('says so when yield.json is unavailable', () => {
    mockUseYield.mockReturnValue({ data: null, isLoading: false, isUnavailable: true });
    render(<YieldEarnedCard />);
    expect(screen.getByText(/not available right now/)).toBeInTheDocument();
  });
});
