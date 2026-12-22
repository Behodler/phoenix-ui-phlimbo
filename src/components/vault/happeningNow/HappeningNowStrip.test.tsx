import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { zeroAddress } from 'viem';
import HappeningNowStrip from './HappeningNowStrip';

const ONE = 10n ** 18n;
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
const s = vi.hoisted(() => ({ addresses: {} as Record<string, string>, results: {} as Record<string, unknown> }));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: undefined }),
  useReadContract: ({ query }: { query: { enabled: boolean } }) => ({ data: query.enabled ? '0x00000000000000000000000000000000000000ff' : undefined }),
  useReadContracts: ({ contracts }: { contracts: { address?: string; functionName: string }[] }) => ({
    data: contracts.map((c) => {
      const result = c.address ? s.results[`${c.address}:${c.functionName}`] : undefined;
      return result === undefined ? { status: 'failure', error: new Error('x') } : { status: 'success', result };
    }),
  }),
}));
vi.mock('../../../contexts/ContractAddressContext', () => ({ useContractAddresses: () => ({ addresses: s.addresses }) }));
vi.mock('../../../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));

const [MINTER, BONFIRE, BOOSTER, HARVESTER] = [1, 2, 3, 4].map(addr);

beforeEach(() => {
  s.addresses = { NudgeDiscountLockableBatchMinter: MINTER, NFTBonfire: BONFIRE, AntimatterBooster: BOOSTER, SYAHarvester: HARVESTER };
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
    [`${addr(0xff)}:getTotalYield`]: 12n * ONE,
  };
});

describe('HappeningNowStrip', () => {
  it('lists what is on and opens the right place', () => {
    const onOpen = vi.fn();
    render(<HappeningNowStrip onOpen={onOpen} />);
    expect(screen.getByRole('heading').textContent).toBe('Happening now');
    fireEvent.click(screen.getByText('Batch of 4 at 50% off'));
    expect(onOpen).toHaveBeenLastCalledWith('whale-discount');
    fireEvent.click(screen.getByText('12 Antimatter, full in 9d'));
    expect(onOpen).toHaveBeenLastCalledWith('bonfire');
    expect(screen.getByText('$12.00 of yield waiting')).toBeTruthy();
  });
  it('turns to "Coming up" when nothing is open', () => {
    s.results[`${MINTER}:previewBatchFor`] = [0n, 0n, 0n, 0n, 0n, 0n, 0n, false];
    render(<HappeningNowStrip onOpen={vi.fn()} />);
    expect(screen.getByRole('heading').textContent).toBe('Coming up');
  });
  it('drops an item whose reads failed', () => {
    delete s.results[`${BONFIRE}:ratePerDay`];
    render(<HappeningNowStrip onOpen={vi.fn()} />);
    expect(screen.queryByText('NFT Bonfire')).toBeNull();
    expect(screen.getByText('Whale Discount')).toBeTruthy();
  });
  it('renders nothing when no contract is deployed', () => {
    s.addresses = { NFTBonfire: zeroAddress };
    expect(render(<HappeningNowStrip onOpen={vi.fn()} />).container.innerHTML).toBe('');
  });
});
