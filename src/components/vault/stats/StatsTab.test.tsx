import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TvlDoc, UseTvlResult } from '../../../hooks/useTvl';
import { parseTvl } from '../../../hooks/useTvl';
import type { UseYieldResult } from '../../../hooks/useYield';
import StatsTab from './StatsTab';
import { day } from './tvlTestDays';
import { yieldTestDoc } from './yieldTestDoc';

const mockUseTvl = vi.fn<() => UseTvlResult>();
vi.mock('../../../hooks/useTvl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useTvl')>();
  return { ...actual, useTvl: () => mockUseTvl() };
});

// The Yield card has its own data source; by default it is still loading, so it adds no text
// the TVL assertions below could collide with.
const mockUseYield = vi.fn<() => UseYieldResult>();
vi.mock('../../../hooks/useYield', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useYield')>();
  return { ...actual, useYield: () => mockUseYield() };
});

const doc = (days: TvlDoc['days'], defillama: TvlDoc['defillama'] = []): TvlDoc => ({
  version: 1,
  chainId: 1,
  generatedAt: '2026-11-30T12:00:00Z',
  days,
  defillama,
});

const TODAY = day('2026-11-30', [33231.72, 9468.87, 14959.47, 67392.82, 3191.69]);
TODAY.totals.protocolOwned = 47975.71;
TODAY.categories.phoenixPools.pools = {
  phUSD_sUSDS: { usd: 62556.16, protocolOwnedShare: 0.6386 },
  Antimatter_sUSDS: { usd: 4836.66, protocolOwnedShare: 1 },
};

describe('StatsTab', () => {
  beforeEach(() => {
    mockUseTvl.mockReset();
    mockUseYield.mockReset();
    mockUseYield.mockReturnValue({ data: null, isLoading: true, isUnavailable: false });
  });

  it('shows a fallback when tvl.json is unavailable', () => {
    mockUseTvl.mockReturnValue({ tvl: null, isLoading: false, isUnavailable: true });
    render(<StatsTab />);
    expect(screen.getByText(/not available right now/)).toBeInTheDocument();
  });

  it('shows the headline, the DefiLlama-comparable figure and every category', () => {
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY]), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.getByTestId('tvl-headline').textContent).toBe('$128,245');
    expect(screen.getByTestId('tvl-comparable').textContent).toBe('$42,701');
    for (const label of ['Minting deposits', 'Stable Staker', 'Staked phUSD', 'Liquidity pools', 'Protocol token liquidity']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText(/63.9% protocol-owned/)).toBeInTheDocument();
  });

  it('never calls phUSD a stablecoin and says it is not locked forever', () => {
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY]), isLoading: false, isUnavailable: false });
    const { container } = render(<StatsTab />);
    expect(container.textContent).not.toMatch(/stablecoin/i);
    expect(container.textContent).not.toMatch(/balancer/i);
    expect(container.textContent).toMatch(/not locked forever/);
  });

  it('extends the category chart back to launch with DefiLlama points before the first snapshot', () => {
    const llama = [
      { date: '2026-06-01', usd: 20000 },
      { date: '2026-11-29', usd: 42000 },
    ];
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY], llama), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.getByRole('img', { name: /by category/ })).toBeInTheDocument();
    expect(screen.getByText(/Full breakdown from 30 Nov/)).toBeInTheDocument();
    expect(screen.getByText(/deposits as DefiLlama lists them/)).toBeInTheDocument();
  });

  it('does not prepend DefiLlama once the snapshots reach back near launch', () => {
    const llama = [
      { date: '2026-11-10', usd: 40000 },
      { date: '2026-11-29', usd: 42000 },
    ];
    const first = { ...TODAY, date: '2026-11-20' };
    mockUseTvl.mockReturnValue({ tvl: doc([first, TODAY], llama), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.queryByText(/Full breakdown from/)).not.toBeInTheDocument();
    expect(screen.queryByText(/deposits as DefiLlama lists them/)).not.toBeInTheDocument();
  });

  it('falls back to the DefiLlama line when there is no earlier series and one snapshot', () => {
    const llama = [
      { date: '2026-11-30', usd: 42000 },
      { date: '2026-12-01', usd: 42500 },
    ];
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY], llama), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.getByRole('img', { name: 'DefiLlama TVL' })).toBeInTheDocument();
  });


  it('shows the stacked chart and lets the visitor switch to the DefiLlama view', async () => {
    const user = userEvent.setup();
    const llama = [
      { date: '2026-06-01', usd: 20000 },
      { date: '2026-11-29', usd: 42000 },
    ];
    const yesterday = day('2026-11-29', [33000, 9400, 14000, 66000, 3100]);
    mockUseTvl.mockReturnValue({ tvl: doc([yesterday, TODAY], llama), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.getByRole('img', { name: /by category/ })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'DefiLlama view' }));
    expect(screen.getByRole('img', { name: 'DefiLlama TVL' })).toBeInTheDocument();
  });

  it('renders the Yield card even when tvl.json is unavailable', () => {
    mockUseTvl.mockReturnValue({ tvl: null, isLoading: false, isUnavailable: true });
    mockUseYield.mockReturnValue({ data: yieldTestDoc(), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    expect(screen.getByText(/TVL figures are not available right now/)).toBeInTheDocument();
    expect(screen.getByTestId('yield-card')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /weekly gross yield/i })).toBeInTheDocument();
  });

  it('renders the Yield card after the History card, before the method note', () => {
    const yesterday = day('2026-11-29', [33000, 9400, 14000, 66000, 3100]);
    mockUseTvl.mockReturnValue({ tvl: doc([yesterday, TODAY]), isLoading: false, isUnavailable: false });
    mockUseYield.mockReturnValue({ data: yieldTestDoc(), isLoading: false, isUnavailable: false });
    render(<StatsTab />);
    const history = screen.getByRole('img', { name: /by category/ });
    const yieldChart = screen.getByRole('img', { name: /weekly gross yield/i });
    const method = screen.getByText(/not locked forever/);
    expect(history.compareDocumentPosition(yieldChart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(yieldChart.compareDocumentPosition(method) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('parseTvl', () => {
  it('rejects another schema version', () => {
    expect(parseTvl({ version: 2, days: [] })).toBeNull();
    expect(parseTvl('nope')).toBeNull();
  });

  it('drops malformed days and points but keeps good ones', () => {
    const out = parseTvl({
      version: 1,
      chainId: 1,
      generatedAt: 'x',
      days: [TODAY, { date: '2026-11-29' }],
      defillama: [{ date: '2026-11-29', usd: 1 }, { date: 5 }],
    });
    expect(out?.days).toHaveLength(1);
    expect(out?.defillama).toHaveLength(1);
  });
});
