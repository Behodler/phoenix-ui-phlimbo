import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { getAddress } from 'viem';
import { useBuyOrderActions, useBuyOrderRun } from './useBuyOrderActions';
import { STABLE_POOLS } from '../data/stableStakerPools';
import type { BuyOrder } from '../lib/buyOrders';

const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const WALLET = addr(0xa1);
const [USDC, PHUSD, STAKER, FARM, ORDERS] = [2, 3, 4, 5, 6].map(addr);
const ONE = 10n ** 18n;

const s = vi.hoisted(() => ({
  capabilities: undefined as unknown,
  account: undefined as { address: string; chainId: number } | undefined,
  chain: {} as Record<string, unknown>,
}));
const fns = vi.hoisted(() => ({
  sendCalls: vi.fn(), sendTransaction: vi.fn(), waitForCallsStatus: vi.fn(), addToast: vi.fn(),
  simulateBlocks: vi.fn(), waitForTransactionReceipt: vi.fn(), refetch: vi.fn(),
}));
vi.mock('wagmi', () => ({
  useAccount: () => ({ address: WALLET, connector: undefined }),
  useChainId: () => 1,
  useConfig: () => ({}),
  useCapabilities: () => ({ data: s.capabilities }),
  usePublicClient: () => ({
    readContract: async ({ address, functionName }: { address: string; functionName: string }) =>
      s.chain[`${address === STAKER ? 'staker.' : address === FARM ? 'farm.' : ''}${functionName}`],
    simulateBlocks: fns.simulateBlocks,
    waitForTransactionReceipt: fns.waitForTransactionReceipt,
  }),
}));
vi.mock('wagmi/actions', () => ({
  getAccount: () => s.account,
  sendCalls: fns.sendCalls, sendTransaction: fns.sendTransaction, waitForCallsStatus: fns.waitForCallsStatus,
}));
vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: { USDC, PhUSD: PHUSD, StableStakerV2: STAKER, PhlimboV3: FARM } }),
}));
vi.mock('../contexts/WalletBalancesContext', () => ({ useWalletBalances: () => ({ refreshWalletBalances: vi.fn() }) }));
vi.mock('../components/ui/ToastProvider', () => ({ useToast: () => ({ addToast: fns.addToast }) }));
vi.mock('../utils/logger', () => ({ log: { debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const market = { config: STABLE_POOLS[0], orders: ORDERS, token: USDC, strategy: undefined };
const order: BuyOrder = { coin: 'usdc', tick: 85, generation: 0, stableLeft: 100_000_000n, phUsd: 50n * ONE, antimatter: ONE };
const lastToast = () => fns.addToast.mock.calls.at(-1)?.[0] as { title: string; description: string };
const act1 = async (fn: (a: ReturnType<typeof useBuyOrderActions>) => Promise<boolean>) => {
  const { result } = renderHook(() => useBuyOrderActions(fns.refetch));
  let ok = false;
  await act(async () => { ok = await fn(result.current); });
  return { ok, result };
};

beforeEach(() => {
  vi.clearAllMocks();
  useBuyOrderRun.setState({ id: null, label: '', bundleRefused: false });
  s.capabilities = { atomic: { status: 'supported' } };
  s.account = { address: WALLET, chainId: 1 };
  s.chain = {
    paused: false, closed: false, totalPrincipal: 0n, totalCap: 10_000_000_000n, balanceOf: 1_000_000_000n, allowance: 0n,
    'staker.paused': false, 'staker.withdrawDisabled': false, 'farm.paused': false, 'farm.MINIMUM_STAKE': 10n ** 15n,
    ordersOf: [{ tick: 85, generation: 0, stableLeft: 0n, phUSD: 60n * ONE, antimatter: ONE }],
  };
  fns.simulateBlocks.mockResolvedValue([{ calls: [{ status: 'success' }] }]);
  fns.sendCalls.mockResolvedValue({ id: '0x1' });
  fns.waitForCallsStatus.mockResolvedValue({ status: 'success', receipts: [{ transactionHash: '0xabc' }] });
  fns.sendTransaction.mockResolvedValue('0xabc');
  fns.waitForTransactionReceipt.mockResolvedValue({ status: 'success', logs: [] });
});

describe('useBuyOrderActions', () => {
  it('places in one atomic bundle when the wallet supports it', async () => {
    const { ok } = await act1((a) => a.place(market, 85, 500_000_000n));
    expect(ok).toBe(true);
    expect(fns.sendCalls.mock.calls[0][1]).toMatchObject({ forceAtomic: true, chainId: 1, account: WALLET });
    expect(fns.sendCalls.mock.calls[0][1].calls).toHaveLength(2);
    expect(lastToast().title).toBe('Order Placed');
    expect(fns.refetch).toHaveBeenCalledOnce();
  });

  it('goes one step at a time when the wallet would first change the account', async () => {
    s.capabilities = { atomic: { status: 'ready' } };
    await act1((a) => a.place(market, 85, 500_000_000n));
    expect(fns.sendCalls).not.toHaveBeenCalled();
    expect(fns.sendTransaction).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the wallet no longer holds enough', { balanceOf: 1n }, /no longer have enough USDC/],
    ['the cap has filled up', { totalPrincipal: 9_900_000_000n }, /no longer room/],
    ['orders are paused', { paused: true }, /paused/],
    ['the Stable Staker is paused', { 'staker.paused': true }, /paused/],
  ])('sends nothing when %s', async (_name, change, message) => {
    Object.assign(s.chain, change);
    const { ok } = await act1((a) => a.place(market, 85, 500_000_000n));
    expect(ok).toBe(false);
    expect(lastToast().description).toMatch(message);
    expect(fns.sendCalls).not.toHaveBeenCalled();
    expect(fns.sendTransaction).not.toHaveBeenCalled();
  });

  it('sends nothing when the dry run fails', async () => {
    fns.simulateBlocks.mockResolvedValue([{ calls: [{ status: 'success' }, { status: 'failure' }] }]);
    await act1((a) => a.place(market, 85, 500_000_000n));
    expect(lastToast().title).toBe('Stopped');
    expect(fns.sendCalls).not.toHaveBeenCalled();
  });

  it('falls back to steps after a refusal, without sending anything itself', async () => {
    fns.sendCalls.mockRejectedValue({ code: 5750 });
    const { result } = await act1((a) => a.place(market, 85, 500_000_000n));
    expect(fns.sendTransaction).not.toHaveBeenCalled();
    expect(result.current.bundle).toBe('none');
  });

  it('stakes the phUSD the order holds now, not the older figure on screen', async () => {
    const { ok } = await act1((a) => a.collectAndStake(market, order));
    expect(ok).toBe(true);
    expect(lastToast().description).toContain('60.00 phUSD');
  });

  it('says where the phUSD is when the stake is refused after collecting', async () => {
    s.capabilities = undefined;
    fns.sendTransaction.mockResolvedValueOnce('0xabc').mockRejectedValueOnce(new Error('User rejected the request'));
    await act1((a) => a.collectAndStake(market, order));
    expect(lastToast().description).toMatch(/collected and is in your wallet/);
  });

  it('will not try to cancel while withdrawals are blocked, unless the contract is closed', async () => {
    s.chain['staker.withdrawDisabled'] = true;
    expect((await act1((a) => a.cancel(market, order))).ok).toBe(false);
    s.chain.closed = true;
    expect((await act1((a) => a.cancel(market, order))).ok).toBe(true);
  });

  it('ignores a second press while one action is running', async () => {
    useBuyOrderRun.setState({ id: 'place' });
    expect((await act1((a) => a.collect(market, order))).ok).toBe(false);
    expect(fns.sendTransaction).not.toHaveBeenCalled();
  });
});
