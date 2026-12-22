import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, erc20Abi, getAddress, type Address } from 'viem';
import { phlimboV3Abi } from '@behodler/phase2-wagmi-hooks';
import { useBuyAndStake, useBuyAndStakeRun, type BuyAndStakeInput } from './useBuyAndStake';

const addr = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const WALLET = addr(0xa1);
const [USDC, PHUSD, HELPER, FARM, PAIR] = [2, 3, 4, 5, 6].map(addr);
const ONE = 10n ** 18n;
const USDC_IN = 100_000_000n;

const s = vi.hoisted(() => ({
  capabilities: undefined as unknown,
  account: undefined as { address: string; chainId: number } | undefined,
  quote: 0n,
  /** What the pre-signing re-read returns, by function name. */
  fresh: {} as Record<string, unknown>,
  farmUsdc: 0n,
  receipts: [] as unknown[],
}));
const fns = vi.hoisted(() => ({
  sendCalls: vi.fn(), sendTransaction: vi.fn(), waitForCallsStatus: vi.fn(), addToast: vi.fn(),
  simulateBlocks: vi.fn(), waitForTransactionReceipt: vi.fn(), onDone: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: WALLET, connector: undefined }),
  useChainId: () => 1,
  useConfig: () => ({}),
  useCapabilities: () => ({ data: s.capabilities }),
  usePublicClient: () => ({
    readContract: async ({ functionName, args }: { functionName: string; args?: unknown[] }) =>
      functionName === 'balanceOf' && args?.[0] === FARM ? s.farmUsdc : s.fresh[functionName],
    simulateBlocks: fns.simulateBlocks,
    waitForTransactionReceipt: fns.waitForTransactionReceipt,
  }),
  useReadContract: ({ functionName }: { functionName: string }) => ({
    data: { balanceOf: 1_000_000_000n, allowance: 0n, quoteToPhUSD: s.quote }[functionName],
    isLoading: false, isError: false, refetch: vi.fn(),
  }),
}));
vi.mock('wagmi/actions', () => ({
  getAccount: () => s.account,
  sendCalls: fns.sendCalls, sendTransaction: fns.sendTransaction, waitForCallsStatus: fns.waitForCallsStatus,
}));
vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: { USDC, PhUSD: PHUSD, UniswapHelper: HELPER, PhlimboV3: FARM, PhusdSusdsPair: PAIR } }),
}));
vi.mock('../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));
vi.mock('../contexts/WalletBalancesContext', () => ({ useWalletBalances: () => ({ refreshWalletBalances: vi.fn() }) }));
vi.mock('../components/ui/ToastProvider', () => ({ useToast: () => ({ addToast: fns.addToast }) }));
vi.mock('./usePhusdPool', () => ({
  usePhusdPool: () => ({ rPh: 34_000n * 10n ** 18n, rS: 29_500n * 10n ** 18n, totalSupply: 10n ** 21n, spx: 10n ** 18n }),
}));
vi.mock('../utils/logger', () => ({ log: { debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const transfer = (token: Address, value: bigint) => ({
  address: token, data: encodeAbiParameters([{ type: 'uint256' }], [value]),
  topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from: PAIR, to: WALLET } }),
});
const receipt = (logs: unknown[] = [], status = 'success') => ({ status, logs });
const fnOf = (data: `0x${string}`) =>
  decodeFunctionData({ abi: [...erc20Abi, ...phlimboV3Abi.filter((e) => e.type === 'function' && ['stake', 'claim'].includes(e.name))], data });

const setup = (over: Partial<BuyAndStakeInput> = {}) =>
  renderHook(() => useBuyAndStake({ kind: 'stake', usdcIn: USDC_IN, minimumStake: 10n ** 15n, onDone: fns.onDone, ...over })).result;
const run = async (r: ReturnType<typeof setup>, bundle: boolean) => act(async () => { await r.current.run({ bundle }); });
const lastToast = () => fns.addToast.mock.calls.at(-1)?.[0] as { type: string; title: string; description: string };

beforeEach(() => {
  vi.clearAllMocks();
  useBuyAndStakeRun.setState({ kind: null, mode: 'steps', steps: [], stepIdx: 0, bundleRefused: false });
  s.capabilities = { atomic: { status: 'supported' } };
  s.account = { address: WALLET, chainId: 1 };
  s.quote = 114n * ONE;
  s.fresh = { paused: false, balanceOf: 1_000_000_000n, allowance: 0n, quoteToPhUSD: 114n * ONE, pendingStable: USDC_IN };
  s.farmUsdc = 10n * USDC_IN;
  s.receipts = [];
  fns.simulateBlocks.mockResolvedValue([{ calls: [{ status: 'success' }] }]);
  fns.sendCalls.mockResolvedValue({ id: '0x1' });
  fns.waitForCallsStatus.mockResolvedValue({ status: 'success', receipts: [{ transactionHash: '0xabc' }] });
  fns.sendTransaction.mockResolvedValue('0xabc');
  fns.waitForTransactionReceipt.mockImplementation(async () => s.receipts.shift() ?? receipt());
});

describe('useBuyAndStake: bundle', () => {
  it('sends one atomic bundle that stakes only the guaranteed minimum', async () => {
    const r = setup();
    const min = r.current.quote.minOutWei;
    await run(r, true);
    const { calls, forceAtomic, chainId, account } = fns.sendCalls.mock.calls[0][1];
    expect({ forceAtomic, chainId, account }).toEqual({ forceAtomic: true, chainId: 1, account: WALLET });
    expect(calls).toHaveLength(4);
    expect(fnOf(calls[3].data)).toEqual({ functionName: 'stake', args: [min, WALLET] });
    expect(fns.sendTransaction).not.toHaveBeenCalled();
    expect(lastToast().title).toBe('Staked');
    expect(fns.onDone).toHaveBeenCalledOnce();
  });

  it('does not report success when the chain disagrees with the wallet', async () => {
    s.receipts = [receipt([], 'reverted')];
    await run(setup(), true);
    expect(lastToast().title).toBe('Stopped');
  });

  it('falls back to steps after a refusal, without sending anything itself', async () => {
    fns.sendCalls.mockRejectedValue({ cause: { code: 5750 } });
    const r = setup();
    await run(r, true);
    expect(fns.sendTransaction).not.toHaveBeenCalled();
    expect(r.current.bundle).toBe('none');
    expect(r.current.busy).toBe(false);
  });
});

describe('useBuyAndStake: one step at a time', () => {
  it('stakes exactly the phUSD the swap delivered', async () => {
    s.receipts = [receipt(), receipt([transfer(PHUSD, 113_900n * 10n ** 15n)])];
    await run(setup(), false);
    expect(fns.sendTransaction).toHaveBeenCalledTimes(4);
    const sent = fns.sendTransaction.mock.calls.map(([, tx]) => tx);
    expect(fnOf(sent[2].data).args).toEqual([FARM, 113_900n * 10n ** 15n]);
    expect(fnOf(sent[3].data).args).toEqual([113_900n * 10n ** 15n, WALLET]);
  });

  it('stops when the wallet account changes midway', async () => {
    fns.waitForTransactionReceipt.mockImplementationOnce(async () => {
      s.account = { address: addr(0xb2), chainId: 1 };
      return receipt();
    });
    await run(setup(), false);
    expect(fns.sendTransaction).toHaveBeenCalledOnce();
    expect(lastToast().description).toContain('changed');
  });

  it('says where the phUSD is when the stake is cancelled after the purchase', async () => {
    s.receipts = [receipt(), receipt([transfer(PHUSD, 114n * ONE)])];
    fns.sendTransaction.mockResolvedValueOnce('0x1').mockResolvedValueOnce('0x2').mockRejectedValueOnce(new Error('User rejected the request'));
    await run(setup(), false);
    expect(lastToast().description).toContain('in your wallet');
  });

  it('reinvest spends nothing if the claim paid less than expected', async () => {
    s.receipts = [receipt([transfer(USDC, USDC_IN - 1n)])];
    await run(setup({ kind: 'reinvest' }), false);
    expect(fns.sendTransaction).toHaveBeenCalledOnce();
    expect(lastToast().title).toBe('Stopped');
  });
});

describe('useBuyAndStake: checks before the wallet opens', () => {
  const blocked: [string, () => void, Partial<BuyAndStakeInput>?][] = [
    ['the farm is paused', () => { s.fresh.paused = true; }],
    ['the price moved below the minimum shown', () => { s.fresh.quoteToPhUSD = 113n * ONE; }],
    ['the balance dropped', () => { s.fresh.balanceOf = 1n; }],
    ['the claimable reward dropped', () => { s.fresh.pendingStable = USDC_IN - 1n; }, { kind: 'reinvest' }],
    ['the farm cannot pay the reward', () => { s.farmUsdc = 0n; }, { kind: 'reinvest' }],
    ['the amount is below the smallest stake', () => {}, { minimumStake: 1_000n * ONE }],
    ['the dry run fails', () => { fns.simulateBlocks.mockResolvedValue([{ calls: [{ status: 'success' }, { status: 'failure' }] }]); }],
  ];
  it.each(blocked)('sends nothing when %s', async (_, arrange, over) => {
    const r = setup(over);
    arrange();
    await run(r, true);
    await run(r, false);
    expect(fns.sendCalls).not.toHaveBeenCalled();
    expect(fns.sendTransaction).not.toHaveBeenCalled();
    expect(lastToast().title).toBe('Stopped');
  });

  it('carries on when the RPC cannot do a dry run', async () => {
    fns.simulateBlocks.mockRejectedValue(new Error('method not found'));
    await run(setup(), true);
    expect(fns.sendCalls).toHaveBeenCalledOnce();
  });

  it('allows only one run at a time', async () => {
    const r = setup();
    useBuyAndStakeRun.setState({ kind: 'reinvest' });
    await run(r, true);
    expect(fns.sendCalls).not.toHaveBeenCalled();
  });
});
