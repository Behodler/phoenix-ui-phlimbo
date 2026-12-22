import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import BuyOrdersPanel from './BuyOrdersPanel';
import { STABLE_POOLS } from '../../../data/stableStakerPools';
import type { BuyOrderCoin, BuyOrders } from '../../../hooks/useBuyOrders';

const E18 = 10n ** 18n;
const actions = vi.hoisted(() => ({
  bundle: 'none', place: vi.fn(), collect: vi.fn(), collectAndStake: vi.fn(), cancel: vi.fn(),
}));
let state: BuyOrders;
vi.mock('../../../hooks/useBuyOrders', () => ({ useBuyOrders: () => state }));
vi.mock('../../../hooks/useBuyOrderActions', async (original) => ({
  ...(await original<typeof import('../../../hooks/useBuyOrderActions')>()),
  useBuyOrderActions: () => actions,
}));

const coin = (i: number, over: Partial<BuyOrderCoin> = {}): BuyOrderCoin => {
  const unit = 10n ** BigInt(STABLE_POOLS[i].decimals);
  return {
    config: STABLE_POOLS[i], orders: `0x${'1'.repeat(40)}`, token: `0x${'2'.repeat(40)}`, strategy: undefined,
    depth: new Map([[82, 300]]), totalPrincipal: 300n * unit, totalCap: 5_000n * unit, minOrder: 10n * unit, keeperFeeBps: 50,
    conversionCostBps: 0, paused: false, closed: false, staker: { perSecond: 2.756 / 86_400, totalStaked: 3_423 },
    withdrawDisabled: false, haircutBps: i === 1 ? 30 : 0, balance: 6_000n * unit, ...over,
  };
};
beforeEach(() => {
  vi.clearAllMocks();
  actions.place.mockResolvedValue(true);
  state = {
    coins: [coin(0), coin(1), coin(2)], connected: true, price: 0.888, farm: { perSecond: 1912 / 31_536_000, totalStaked: 19_144 },
    stakerPaused: false, claimEnabled: true, mine: [], refetch: vi.fn(),
  };
});
const type = (v: string) => fireEvent.change(screen.getByLabelText('You put in'), { target: { value: v } });

describe('BuyOrdersPanel: new order', () => {
  it('shows how far the price has to drop and the yield there', () => {
    render(<BuyOrdersPanel />);
    expect(screen.getByRole('slider')).toHaveValue('85');
    expect(screen.getByText('5.0%')).toBeInTheDocument();
    expect(screen.getByText('It is 11.2% at the price now')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('slider'), { target: { value: '99' } });
    expect(screen.getByText('It would start buying straight away')).toBeInTheDocument();
  });

  it('goes down to one cent and steps a cent at a time', () => {
    render(<BuyOrdersPanel />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lower the price by one cent' }));
    expect(screen.getByRole('slider')).toHaveValue('1');
    expect(screen.getByRole('button', { name: 'Lower the price by one cent' })).toBeDisabled();
    type('1000');
    // The order would be most of the farm, so its own yield is far below the headline figure.
    expect(screen.getByText('998.7%', { selector: 'b' })).toBeInTheDocument();
    expect(screen.getByText(/About \$1,604\.\d\d a year \(160\.\d%\)/)).toBeInTheDocument();
  });

  it('keeps the chosen limit when the market moves', () => {
    const { rerender } = render(<BuyOrdersPanel />);
    state = { ...state, price: 0.7 };
    rerender(<BuyOrdersPanel />);
    expect(screen.getByRole('slider')).toHaveValue('85');
  });

  it.each([
    ['', 'Enter an amount'],
    ['5', 'Enter 10 USDC or more'],
    ['7000', 'Not enough USDC'],
    ['4800', 'Only room for 4,700 USDC more'],
  ])('with "%s" the button says "%s"', (value, label) => {
    render(<BuyOrdersPanel />);
    type(value);
    expect(screen.getByRole('button', { name: label })).toBeDisabled();
  });

  it('places in the coin and at the price chosen, and counts the USDe haircut', () => {
    render(<BuyOrdersPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'USDe' }));
    fireEvent.click(screen.getByRole('button', { name: /^Use \$0\.80/ }));
    type('1000');
    expect(screen.getByText('At least 1,246.25 phUSD')).toBeInTheDocument();
    expect(screen.getByText(/USDe is counted at 99.7%/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect(actions.place).toHaveBeenCalledWith(state.coins[1], 80, 1_000n * E18);
  });

  it('never shows an unknown figure as zero', () => {
    state = { ...state, farm: undefined, coins: [coin(0, { depth: undefined, haircutBps: undefined, keeperFeeBps: undefined })] };
    render(<BuyOrdersPanel />);
    type('100');
    expect(screen.queryByText(/^0(\.0+)?%$/)).toBeNull();
    expect(screen.getByText('Loading the orders…')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(5);
  });
});

describe('BuyOrdersPanel: your orders', () => {
  const mine = { coin: 'usdc' as const, tick: 85, generation: 0, stableLeft: 200_000_000n, phUsd: 100n * E18, antimatter: 2n * E18 };

  it('offers collect, collect and stake, and cancel', () => {
    state = { ...state, mine: [mine] };
    render(<BuyOrdersPanel />);
    expect(screen.getByText('Partly filled')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collect and stake phUSD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Collect to wallet' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel, take back USDC' }));
    for (const fn of [actions.collectAndStake, actions.collect, actions.cancel]) expect(fn).toHaveBeenCalledWith(state.coins[0], mine);
  });

  it('blocks cancelling while the Stable Staker is paused, but not collecting phUSD', () => {
    state = { ...state, stakerPaused: true, mine: [mine] };
    render(<BuyOrdersPanel />);
    expect(screen.getByRole('button', { name: 'Cancel, take back USDC' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Collect to wallet' })).toBeEnabled();
  });

  it('does not offer to collect Antimatter that cannot be paid yet', () => {
    state = { ...state, claimEnabled: false, mine: [{ ...mine, phUsd: 0n }] };
    render(<BuyOrdersPanel />);
    expect(screen.getByRole('button', { name: 'Collect to wallet' })).toBeDisabled();
  });
});
