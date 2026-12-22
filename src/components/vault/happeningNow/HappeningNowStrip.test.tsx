import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { zeroAddress } from 'viem';
import HappeningNowStrip from './HappeningNowStrip';

const ONE = 10n ** 18n;
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const s = vi.hoisted(() => ({ addresses: {} as Record<string, string>, results: {} as Record<string, unknown> }));

const { multicall, appReads } = vi.hoisted(() => ({ multicall: vi.fn(), appReads: vi.fn() }));
vi.mock('../../../wagmiConfig', () => ({ freeMainnetClient: { multicall } }));
vi.mock('wagmi', () => ({
  useAccount: () => ({ address: undefined }),
  useChainId: () => 1,
  useConfig: () => ({}),
}));
vi.mock('wagmi/actions', () => ({ readContracts: appReads }));
vi.mock('../../../contexts/ContractAddressContext', () => ({ useContractAddresses: () => ({ addresses: s.addresses }) }));
vi.mock('../../../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));

const [MINTER, BONFIRE, BOOSTER, SYA] = [1, 2, 3, 4].map(addr);

type Call = { address: string; functionName: string };
const mount = async (onOpen = vi.fn()) => {
  const view = render(<QueryClientProvider client={new QueryClient()}><HappeningNowStrip onOpen={onOpen} /></QueryClientProvider>);
  await act(() => vi.advanceTimersByTimeAsync(10));
  return view;
};

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  vi.useFakeTimers();
  appReads.mockReset();
  multicall.mockReset().mockImplementation(async ({ contracts }: { contracts: Call[] }) =>
    contracts.map((c) => {
      const result = s.results[`${c.address}:${c.functionName}`];
      return result === undefined ? { status: 'failure', error: new Error('x') } : { status: 'success', result };
    }));
  s.addresses = { NudgeDiscountLockableBatchMinter: MINTER, NFTBonfire: BONFIRE, AntimatterBooster: BOOSTER, StableYieldAccumulator: SYA };
  s.results = {
    [`${MINTER}:previewBatchFor`]: [2n, 4n, 2n, 0n, 0n, 0n, 0n, false],
    [`${MINTER}:previewBoost`]: [0n, 0, 50, 0n],
    [`${MINTER}:discountPercent`]: 50,
    [`${MINTER}:paused`]: false,
    [`${BONFIRE}:pendingPayout`]: 12n * ONE,
    [`${BONFIRE}:ratePerDay`]: 2n * ONE,
    [`${BONFIRE}:maxPayout`]: 30n * ONE,
    [`${BONFIRE}:paused`]: false,
    [`${BOOSTER}:boostBps`]: 1500,
    [`${BOOSTER}:paused`]: false,
    [`${BOOSTER}:previewBoost`]: [false, 3, 0n, 0n, 0n, 0n],
    [`${SYA}:getTotalYield`]: 12n * ONE,
  };
});

describe('HappeningNowStrip', () => {
  it('lists what is on and opens the right place', async () => {
    const onOpen = vi.fn();
    await mount(onOpen);
    expect(screen.getByRole('heading').textContent).toBe('Happening now');
    fireEvent.click(screen.getByText('Batch of 4 at 50% off'));
    expect(onOpen).toHaveBeenLastCalledWith('whale-discount');
    fireEvent.click(screen.getByText('12 Antimatter, full in 9d'));
    expect(onOpen).toHaveBeenLastCalledWith('bonfire');
    expect(screen.getByText('$12.00 of yield waiting')).toBeTruthy();
  });
  it('turns to "Coming up" when nothing is open', async () => {
    s.results[`${MINTER}:previewBatchFor`] = [0n, 0n, 0n, 0n, 0n, 0n, 0n, false];
    await mount();
    expect(screen.getByRole('heading').textContent).toBe('Coming up');
  });
  it('drops an item whose reads failed', async () => {
    delete s.results[`${BONFIRE}:ratePerDay`];
    await mount();
    expect(screen.queryByText('NFT Bonfire')).toBeNull();
    expect(screen.getByText('Whale Discount')).toBeTruthy();
  });
  it('renders nothing when no contract is deployed', async () => {
    s.addresses = { NFTBonfire: zeroAddress };
    expect((await mount()).container.innerHTML).toBe('');
  });
  it('makes one request on opening, then one every ten minutes, even when the visitor comes back', async () => {
    await mount();
    expect(multicall).toHaveBeenCalledTimes(1);
    act(() => { window.dispatchEvent(new Event('visibilitychange')); });
    await act(() => vi.advanceTimersByTimeAsync(9 * 60_000));
    expect(multicall).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(multicall).toHaveBeenCalledTimes(2);
  });
  it('hides, without retrying or using the paid endpoint, when the free ones are down', async () => {
    s.results = {};
    expect((await mount()).container.innerHTML).toBe('');
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(multicall).toHaveBeenCalledTimes(1);
    expect(appReads).not.toHaveBeenCalled();
  });
});
