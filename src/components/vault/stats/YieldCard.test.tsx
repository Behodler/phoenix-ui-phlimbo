import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { UseYieldResult } from '../../../hooks/useYield';
import YieldCard from './YieldCard';
import { yieldTestDoc } from './yieldTestDoc';

const mockUseYield = vi.fn<() => UseYieldResult>();
vi.mock('../../../hooks/useYield', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useYield')>();
  return { ...actual, useYield: () => mockUseYield() };
});

const ready = (data = yieldTestDoc()): UseYieldResult => ({ data, isLoading: false, isUnavailable: false });

/** jsdom lays nothing out, so give the chart a real box before hovering it. */
const hoverAt = (svg: Element, fraction: number) => {
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 640,
    height: 240,
    right: 640,
    bottom: 240,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  fireEvent.mouseMove(svg, { clientX: 640 * fraction, clientY: 100 });
};

describe('YieldCard', () => {
  beforeEach(() => mockUseYield.mockReset());

  it('shows a loading state', () => {
    mockUseYield.mockReturnValue({ data: null, isLoading: true, isUnavailable: false });
    render(<YieldCard />);
    expect(screen.getByText('Yield')).toBeInTheDocument();
    expect(screen.getByText(/Loading yield/)).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('shows an unavailable state when yield.json is missing or unreadable', () => {
    mockUseYield.mockReturnValue({ data: null, isLoading: false, isUnavailable: true });
    render(<YieldCard />);
    expect(screen.getByText('Yield history is not available right now.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('renders the chart with an accessible name, the legend and the method note', () => {
    mockUseYield.mockReturnValue(ready());
    render(<YieldCard />);
    expect(screen.getByRole('img', { name: /weekly gross yield/i })).toBeInTheDocument();
    for (const label of ['USDC (autoUSD)', 'USDe (sUSDe)', 'DOLA (sDOLA)']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/Gross yield generated each week/)).toBeInTheDocument();
    expect(screen.getByText(/The latest week is still accruing/)).toBeInTheDocument();
  });

  it('draws the provisional last segment faded and dashed', () => {
    mockUseYield.mockReturnValue(ready());
    render(<YieldCard />);
    const seg = screen.getByTestId('yield-provisional');
    const paths = seg.querySelectorAll('path');
    expect(paths.length).toBe(6);
    expect(paths[0].getAttribute('fill-opacity')).toBe('0.25');
    expect(paths[1].getAttribute('stroke-dasharray')).toBe('4 4');
  });

  it('has no provisional segment when the last week is settled', () => {
    const doc = yieldTestDoc();
    doc.weeks[doc.weeks.length - 1].provisional = false;
    mockUseYield.mockReturnValue(ready(doc));
    render(<YieldCard />);
    expect(screen.queryByTestId('yield-provisional')).not.toBeInTheDocument();
  });

  it('shows a week tooltip that omits strategies with no yield yet', () => {
    mockUseYield.mockReturnValue(ready());
    render(<YieldCard />);
    hoverAt(screen.getByRole('img', { name: /weekly gross yield/i }), 0.1);
    const header = screen.getByText(/^Week of 14 Sept? 2026$/);
    expect((header.parentElement as HTMLElement).style.transform).toBe('translateX(12px)');
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getByText('$60')).toBeInTheDocument();
    // DOLA has 0 in the first week, so only the legend names it.
    expect(screen.getAllByText('DOLA (sDOLA)')).toHaveLength(1);
    expect(screen.getAllByText('USDC (autoUSD)')).toHaveLength(2);
  });

  it('marks the provisional week in the tooltip header', () => {
    mockUseYield.mockReturnValue(ready());
    render(<YieldCard />);
    hoverAt(screen.getByRole('img', { name: /weekly gross yield/i }), 0.99);
    const header = screen.getByText('Week of 30 Nov 2026 · accruing (provisional)');
    expect(header).toBeInTheDocument();
    // Past 60% of the width the tooltip flips to the left of the crosshair.
    expect((header.parentElement as HTMLElement).style.transform).toContain('-100%');
  });

  it('says there is not enough history with fewer than two weeks', () => {
    const doc = yieldTestDoc();
    doc.weeks = doc.weeks.slice(-1);
    mockUseYield.mockReturnValue(ready(doc));
    render(<YieldCard />);
    expect(screen.getByText('Not enough history yet')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
