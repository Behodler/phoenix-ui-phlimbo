import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { TvlDoc, UseTvlResult } from '../../../hooks/useTvl';
import { parseTvl } from '../../../hooks/useTvl';
import StatsTab from './StatsTab';
import { day } from './tvlTestDays';

const mockUseTvl = vi.fn<() => UseTvlResult>();
vi.mock('../../../hooks/useTvl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useTvl')>();
  return { ...actual, useTvl: () => mockUseTvl() };
});

vi.mock('../../../hooks/useYield', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useYield')>();
  return { ...actual, useYield: () => ({ data: null, isLoading: false, isUnavailable: true }) };
});
vi.mock('../../../hooks/useEventHistory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../hooks/useEventHistory')>();
  return { ...actual, useEventHistory: () => ({ history: null, isLoading: false, isUnavailable: true }) };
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
  });

  it('shows a fallback when tvl.json is unavailable', () => {
    mockUseTvl.mockReturnValue({ tvl: null, isLoading: false, isUnavailable: true });
    render(<StatsTab />);
    expect(screen.getByText(/TVL figures are not available right now/)).toBeInTheDocument();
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

  it('never calls phUSD a stablecoin or mentions Balancer', () => {
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY]), isLoading: false, isUnavailable: false });
    const { container } = render(<StatsTab />);
    expect(container.textContent).not.toMatch(/stablecoin/i);
    expect(container.textContent).not.toMatch(/balancer/i);
    expect(container.textContent).not.toMatch(/locked forever/i);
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
});

describe('StatsTab interactivity', () => {
  const EARLY = day('2026-06-01', [20000, 5000, 8000, 40000, 1000]);
  const MID = day('2026-11-20', [30000, 9000, 14000, 60000, 3000]);
  MID.categories.minting.tokens = { USDC: 14000, DOLA: 12000, USDe: 4000 };

  beforeEach(() => {
    mockUseTvl.mockReset();
    mockUseTvl.mockReturnValue({ tvl: doc([EARLY, MID, TODAY]), isLoading: false, isUnavailable: false });
  });

  it('shows the change over the chosen range and narrows it with the range buttons', async () => {
    const user = userEvent.setup();
    render(<StatsTab />);
    // All time: baseline is 1 Jun ($74,000 -> $128,245).
    expect(screen.getByTestId('tvl-change').textContent).toMatch(/^\+\$54,245 \(\+73\.3%\) since 1 Jun 2026$/);
    await user.click(screen.getByRole('tab', { name: '1M' }));
    // 1M: baseline is 20 Nov ($116,000).
    expect(screen.getByTestId('tvl-change').textContent).toMatch(/since 20 Nov 2026/);
  });

  it('pins a day from the chart, shows it in the headline, and returns to the latest', async () => {
    const user = userEvent.setup();
    render(<StatsTab />);
    const chart = screen.getByRole('img', { name: /by category/ });
    chart.focus();
    await user.keyboard('{ArrowLeft}');
    // From no pin, the first arrow pins the last day; the next steps back one day.
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByTestId('tvl-headline').textContent).toBe('$116,000');
    expect(screen.getByTestId('tvl-pin')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to latest' }));
    expect(screen.getByTestId('tvl-headline').textContent).toBe('$128,245');
    expect(screen.queryByTestId('tvl-shown-date')).not.toBeInTheDocument();
  });

  it('hides and shows a category in the chart, always keeping one', async () => {
    const user = userEvent.setup();
    render(<StatsTab />);
    const group = screen.getByRole('group', { name: /show or hide/i });
    const buttons = Array.from(group.querySelectorAll('button'));
    await user.click(buttons[3]);
    expect(buttons[3]).toHaveAttribute('aria-pressed', 'false');
    for (const b of buttons.slice(0, 4)) if (b.getAttribute('aria-pressed') === 'true') await user.click(b);
    // The last visible one cannot be switched off.
    await user.click(buttons[4]);
    expect(buttons[4]).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens a category row to show its token-by-token detail', async () => {
    const user = userEvent.setup();
    TODAY.categories.minting.tokens = { USDC: 14632.21, DOLA: 14658.23, USDe: 3941.28 };
    render(<StatsTab />);
    const row = screen.getByRole('button', { name: /Minting deposits/, expanded: false });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    await user.click(row);
    const detail = screen.getByTestId('tvl-detail-minting');
    expect(detail.textContent).toMatch(/USDC14,632/);
    expect(detail.textContent).toMatch(/DOLA14,658/);
    await user.click(screen.getByRole('button', { name: /Liquidity pools/, expanded: false }));
    expect(screen.getByTestId('tvl-detail-phoenixPools').textContent).toMatch(/phUSD\/sUSDS/);
    delete TODAY.categories.minting.tokens;
  });
});

describe('StatsTab milestones', () => {
  beforeEach(() => {
    mockUseTvl.mockReset();
    const days = [day('2026-06-01', [1, 1, 1, 1, 1]), day('2026-11-15', [2, 2, 2, 2, 2]), TODAY];
    mockUseTvl.mockReturnValue({ tvl: doc(days), isLoading: false, isUnavailable: false });
  });

  it('opens and closes a milestone from its key, without pinning a day', async () => {
    const user = userEvent.setup();
    render(<StatsTab />);
    const key = screen.getByRole('button', { name: /NFT Bonfire/ });
    await user.click(key);
    expect(screen.getByTestId('milestone-detail').textContent).toMatch(/10 Nov 2026/);
    expect(screen.queryByTestId('tvl-pin')).not.toBeInTheDocument();
    await user.click(key);
    expect(screen.queryByTestId('milestone-detail')).not.toBeInTheDocument();
  });

  it('opens a milestone from its chart marker, without pinning a day', () => {
    render(<StatsTab />);
    fireEvent.pointerDown(screen.getByTestId('tvl-milestone-whale-discount'));
    expect(screen.getByTestId('milestone-detail').textContent).toMatch(/Whale Discount/);
    expect(screen.queryByTestId('tvl-pin')).not.toBeInTheDocument();
  });

  it('lists only milestones inside the chosen range', async () => {
    const user = userEvent.setup();
    render(<StatsTab />);
    // Step lock (4 Dec) is after the last reading (30 Nov).
    expect(screen.queryByRole('button', { name: /Step lock/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Uniswap/ })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: '1M' }));
    expect(screen.queryByRole('button', { name: /Uniswap/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Whale Discount/ })).toBeInTheDocument();
  });
});

describe('StatsTab category buttons', () => {
  beforeEach(() => {
    mockUseTvl.mockReset();
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY]), isLoading: false, isUnavailable: false });
  });

  it.each([
    ['Mint phUSD', { tab: 'Mint' }],
    ['Stake for Antimatter', { tab: 'Stake', section: 'stable-pools' }],
    ['Stake phUSD', { tab: 'Stake' }],
    ['Add liquidity', { tab: 'Market', section: 'liquidity' }],
    ['Mint an NFT', { tab: 'NFT' }],
  ])('%s goes to its tab without opening the row', async (label, to) => {
    const onNavigate = vi.fn();
    render(<StatsTab onNavigate={onNavigate} />);
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
    expect(onNavigate).toHaveBeenCalledExactlyOnceWith(to);
    expect(screen.queryByTestId(/^tvl-detail-/)).not.toBeInTheDocument();
  });
});

describe('StatsTab admin-only notes', () => {
  beforeEach(() => {
    mockUseTvl.mockReset();
    mockUseTvl.mockReturnValue({ tvl: doc([TODAY]), isLoading: false, isUnavailable: false });
  });

  it('hides the reading date and method notes from visitors', () => {
    const { container } = render(<StatsTab />);
    expect(container.textContent).not.toMatch(/Latest reading/);
    expect(container.textContent).not.toMatch(/Last reading/);
    expect(container.textContent).not.toMatch(/locked forever/);
  });

  it('shows them to admins', () => {
    const { container } = render(<StatsTab hasAdminAccess />);
    expect(screen.getByTestId('tvl-shown-date').textContent).toMatch(/Latest reading, 30 Nov 2026/);
    expect(container.textContent).toMatch(/Last reading: 30 Nov 2026/);
    expect(container.textContent).toMatch(/not locked forever/);
    expect(container.textContent).not.toMatch(/stablecoin/i);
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
