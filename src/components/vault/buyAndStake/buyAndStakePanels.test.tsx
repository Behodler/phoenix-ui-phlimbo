import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import StakeFromUsdcPanel from './StakeFromUsdcPanel';
import ReinvestPanel from './ReinvestPanel';
import type { BuyAndStake } from '../../../hooks/useBuyAndStake';
import type { SwapQuote } from '../../../lib/uniV2Math';

const ONE = 10n ** 18n;
const mocks = vi.hoisted(() => ({ state: {} as Record<string, unknown>, run: vi.fn(), gasUsd: null as number | null }));

vi.mock('../../../hooks/useBuyAndStake', () => ({
  useBuyAndStake: () => mocks.state,
  useBuyAndStakeRun: () => ({ kind: null, mode: 'steps', steps: [], stepIdx: 0, bundleRefused: false }),
}));
vi.mock('../../../hooks/usePhusdPool', () => ({ usePhusdPool: () => undefined }));
vi.mock('../../../hooks/useReinvestGasUsd', () => ({ useReinvestGasUsd: () => mocks.gasUsd }));

const quote = (over: Partial<SwapQuote> = {}) =>
  ({ valid: true, quoting: false, inA: 100, outA: 114, minOutWei: 113n * ONE, impact: 0.003, ...over }) as SwapQuote;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.gasUsd = null;
  mocks.state = {
    available: true, connected: true, usdcBalance: 500_000_000n, quote: quote(), impactTooHigh: false, bundle: 'supported',
    previewSteps: ['approve-usdc', 'swap', 'approve-phusd', 'stake'], busy: false, run: mocks.run,
  } satisfies BuyAndStake;
});

const stakePanel = (amount = '100', paused = false) => {
  render(<StakeFromUsdcPanel paused={paused} minimumStake={10n ** 15n} onDone={vi.fn()} />);
  if (amount) fireEvent.change(screen.getByLabelText('You pay'), { target: { value: amount } });
};
const button = (name: RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('StakeFromUsdcPanel', () => {
  it('offers one confirmation, with the step-by-step way beside it', () => {
    stakePanel();
    fireEvent.click(button(/Buy and stake \(1 confirmation\)/));
    expect(mocks.run).toHaveBeenLastCalledWith({ bundle: true });
    fireEvent.click(button(/one by one instead/));
    expect(mocks.run).toHaveBeenLastCalledWith({ bundle: false });
    expect(screen.queryByText(/smart account/)).toBeNull();
  });

  it('explains the smart account switch before the wallet asks for it', () => {
    mocks.state.bundle = 'ready';
    stakePanel();
    expect(screen.getByText(/switch this account to a smart account/)).toBeTruthy();
  });

  it('counts the confirmations for a wallet that cannot combine them', () => {
    mocks.state.bundle = 'none';
    stakePanel();
    fireEvent.click(button(/Buy and stake \(4 confirmations\)/));
    expect(mocks.run).toHaveBeenLastCalledWith({ bundle: false });
    expect(screen.queryByText(/one by one instead/)).toBeNull();
  });

  it.each([
    ['Enter an amount', '', {}, false],
    ['Not enough USDC', '501', {}, false],
    ['The farm is paused', '100', {}, true],
    ['Too large for the pool', '100', { impactTooHigh: true }, false],
    ['Below the smallest stake', '100', { quote: quote({ minOutWei: 1n }) }, false],
    ['No price available', '100', { quote: quote({ valid: false }) }, false],
  ])('blocks with "%s"', (label, amount, over, paused) => {
    Object.assign(mocks.state, over);
    stakePanel(amount, paused);
    expect(button(new RegExp(label)).disabled).toBe(true);
  });

  it('asks for a tick above 5% price impact, and again if it gets worse', () => {
    mocks.state.quote = quote({ impact: 0.08 });
    const { rerender } = render(<StakeFromUsdcPanel paused={false} minimumStake={1n} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('You pay'), { target: { value: '100' } });
    expect(button(/1 confirmation/).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(button(/1 confirmation/).disabled).toBe(false);
    mocks.state.quote = quote({ impact: 0.12 });
    rerender(<StakeFromUsdcPanel paused={false} minimumStake={1n} onDone={vi.fn()} />);
    expect(button(/1 confirmation/).disabled).toBe(true);
  });
});

describe('ReinvestPanel', () => {
  const panel = (pending: bigint) => render(<ReinvestPanel pendingUsdc={pending} paused={false} minimumStake={1n} onDone={vi.fn()} />);

  it('says to wait when gas takes too much, and still allows it', () => {
    mocks.gasUsd = 1;
    panel(5_000_000n);
    expect(screen.getByText(/Better to wait/).textContent).toContain('$20');
    expect(button(/Reinvest anyway/).disabled).toBe(false);
  });
  it('gives no verdict when gas is unknown', () => {
    panel(5_000_000n);
    expect(screen.queryByText(/Better to wait|small share/)).toBeNull();
  });
  it('is off with nothing to reinvest', () => {
    panel(0n);
    expect(button(/Nothing to reinvest yet/).disabled).toBe(true);
  });
});
