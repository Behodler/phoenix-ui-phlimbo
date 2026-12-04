import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { BaseError, ContractFunctionRevertedError, encodeErrorResult, zeroAddress } from 'viem';
import { useStepLock, STEP_LOCK_TRANSFER_ABI } from './useStepLock';
import { decodeContractError } from '../lib/decodeContractError';

const WALLET = '0x00000000000000000000000000000000000000a1';
const OTHER = '0x00000000000000000000000000000000000000b2';
const GATE = '0xa4ae77554847958ac0854f06601267c9f9c75dfd';
const MINTER = '0xc4fe39a1588807cff8d8897050c39f065ebab0b8';
const NFT = '0x5eb3bc0a489c5a8288765d2336659ebca68fcd00';
const NOW = 1_800_000_000;

type R = { status: 'success' | 'failure'; result?: unknown };
const ok = (result: unknown): R => ({ status: 'success', result });
const fail: R = { status: 'failure' };

/** lockInfo, relockAllowedAt, cooldownHours, enabled, paused, maxReserved, nftToken, potSteps, maxFree, escrow×3, owed×3. */
function reads({
  lockInfo = ok([zeroAddress, 0n, false]) as R,
  relockAllowedAt = 0n,
  cooldownHours = 1n,
  enabled = true,
  paused = false,
  maxReserved = 10n,
  potSteps = 3n,
  maxFree = 50n,
  escrow = [0n, 0n, 0n],
  owed = [0n, 0n, 0n],
} = {}): R[] {
  return [
    lockInfo,
    ok(relockAllowedAt),
    ok(cooldownHours),
    ok(enabled),
    ok(paused),
    ok(maxReserved),
    ok(NFT),
    ok(potSteps),
    ok(maxFree),
    ...escrow.map(ok),
    ...owed.map(ok),
  ];
}

const state = vi.hoisted(() => ({
  wallet: '' as string | undefined,
  gate: '' as string | undefined,
  reads: undefined as R[] | undefined,
  contracts: [] as { functionName: string; args?: unknown[] }[][],
  enabled: [] as (boolean | undefined)[],
  blockTs: 0n,
  receiptStatus: 'success',
  prices: { EYE: 0n, SCX: 0n, Flax: 0n } as Record<string, bigint>,
}));
const fns = vi.hoisted(() => ({
  writeContractAsync: vi.fn(),
  addToast: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: state.wallet }),
  usePublicClient: () => ({ waitForTransactionReceipt: fns.waitForTransactionReceipt }),
  useWriteContract: () => ({ writeContractAsync: fns.writeContractAsync }),
  useBlock: () => ({ data: { timestamp: state.blockTs }, dataUpdatedAt: Date.now() }),
  useReadContracts: ({ contracts, query }: { contracts: { functionName: string }[]; query?: { enabled?: boolean } }) => {
    state.contracts.push(contracts);
    state.enabled.push(query?.enabled);
    if (query?.enabled === false) return { data: undefined, refetch: vi.fn() };
    return { data: state.reads, refetch: vi.fn() };
  },
}));
vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({
    addresses: { StepLockGate: state.gate, NudgeDiscountLockableBatchMinter: MINTER },
    networkType: 'local',
  }),
}));
vi.mock('../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));
vi.mock('../components/ui/ToastProvider', () => ({ useToast: () => ({ addToast: fns.addToast }) }));
vi.mock('./useMinterPageView', () => ({
  useMinterPageView: () => ({
    data: {
      EYE: { priceRaw: state.prices.EYE, decimals: 6, dispatcherIndex: 1 },
      SCX: { priceRaw: state.prices.SCX, decimals: 6, dispatcherIndex: 2 },
      Flax: { priceRaw: state.prices.Flax, decimals: 6, dispatcherIndex: 3 },
    },
  }),
}));
vi.mock('./useClaimNftHoldings', () => ({
  // nftStaticConfig ids: EYE 1, SCX 3, Flax 5.
  useClaimNftHoldings: () => ({ nftHoldings: { 1: 4, 3: 3, 5: 2 }, refetch: vi.fn() }),
}));
vi.mock('../utils/logger', () => ({ log: { debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  state.wallet = WALLET;
  state.gate = GATE;
  state.reads = reads();
  state.contracts = [];
  state.enabled = [];
  state.blockTs = BigInt(NOW);
  state.receiptStatus = 'success';
  state.prices = { EYE: 10_960_000n, SCX: 10_720_000n, Flax: 10_040_000n };
  fns.writeContractAsync.mockResolvedValue('0xb99');
  fns.waitForTransactionReceipt.mockImplementation(async () => ({ status: state.receiptStatus, logs: [] }));
});

describe('useStepLock — reads and state', () => {
  it('gate zero address → unavailable, reads disabled', () => {
    state.gate = zeroAddress;
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('unavailable');
    expect(result.current.gate).toBeUndefined();
    expect(state.enabled.every((e) => e === false)).toBe(true);
  });

  it('reads escrow and owed for the dispatcher indices, owed for the wallet', () => {
    renderHook(() => useStepLock());
    const c = state.contracts.at(-1)!;
    expect(c.map((x) => x.functionName)).toEqual([
      'lockInfo', 'relockAllowedAt', 'relockCooldownHours', 'enabled', 'paused', 'maxReservedSteps', 'nftToken',
      'potSteps', 'maxFreePerBatch', 'escrowOf', 'escrowOf', 'escrowOf', 'owed', 'owed', 'owed',
    ]);
    expect(c.slice(9, 12).map((x) => x.args)).toEqual([[1n], [2n], [3n]]);
    expect(c.slice(12).map((x) => x.args)).toEqual([[WALLET, 1n], [WALLET, 2n], [WALLET, 3n]]);
  });

  it('unlocked: live figures, balances and prices per kind, cap below maxFreePerBatch', () => {
    state.reads = reads({ maxReserved: 10n, maxFree: 8n });
    const { result } = renderHook(() => useStepLock());
    const r = result.current;
    expect(r.status).toBe('unlocked');
    expect(r.stepsArrived).toBe(3);
    expect(r.maxReserved).toBe(7);
    expect(r.kinds.map((k) => [k.id, k.balance, k.dispatcherIndex])).toEqual([
      ['EYE', 4, 1],
      ['SCX', 3, 2],
      ['FLX', 2, 3],
    ]);
    expect(r.kinds[2].priceRaw).toBe(10_040_000n);
  });

  it('cooldown: block time before relockAllowedAt; seconds left counted from the block', () => {
    state.reads = reads({ relockAllowedAt: BigInt(NOW + 1800), cooldownHours: 2n });
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('cooldown');
    expect(result.current.cooldownHours).toBe(2);
    expect(result.current.cooldownSecsLeft).toBeGreaterThan(1795);
    expect(result.current.cooldownSecsLeft).toBeLessThanOrEqual(1800);
  });

  it('cooldown over: block time at/after relockAllowedAt → unlocked', () => {
    state.reads = reads({ relockAllowedAt: BigInt(NOW - 1) });
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('unlocked');
    expect(result.current.cooldownSecsLeft).toBe(0);
  });

  it('mine: wallet holds a live lock; escrow is "held for you"', () => {
    state.reads = reads({ lockInfo: ok([WALLET, 5n, true]), escrow: [1n, 2n, 1n] });
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('mine');
    expect(result.current.reserved).toBe(5);
    expect(result.current.held).toEqual({ EYE: 1, SCX: 2, FLX: 1 });
  });

  it('other: another wallet holds a live lock', () => {
    state.reads = reads({ lockInfo: ok([OTHER, 4n, true]) });
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('other');
    expect(result.current.holder).toBe(OTHER);
  });

  it('lapsed: recorded but not live', () => {
    state.reads = reads({ lockInfo: ok([OTHER, 2n, false]), potSteps: 3n });
    const { result } = renderHook(() => useStepLock());
    expect(result.current.status).toBe('lapsed');
  });

  it('unavailable: disabled, paused, or lockInfo() reverting', () => {
    state.reads = reads({ enabled: false });
    expect(renderHook(() => useStepLock()).result.current.status).toBe('unavailable');
    state.reads = reads({ paused: true });
    expect(renderHook(() => useStepLock()).result.current.status).toBe('unavailable');
    state.reads = reads({ lockInfo: fail });
    expect(renderHook(() => useStepLock()).result.current.status).toBe('unavailable');
  });

  it('owed refunds from owed(wallet, id); none while disconnected', () => {
    state.reads = reads({ owed: [0n, 2n, 1n] });
    expect(renderHook(() => useStepLock()).result.current.owed).toEqual({ EYE: 0, SCX: 2, FLX: 1 });
    state.wallet = undefined;
    expect(renderHook(() => useStepLock()).result.current.owed).toEqual({ EYE: 0, SCX: 0, FLX: 0 });
  });
});

describe('useStepLock — writes', () => {
  it('lock: safeBatchTransferFrom(wallet, gate, ids, amounts, 0x) on the gate\'s nftToken, cheapest first', async () => {
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.lock({ EYE: 2, SCX: 2, FLX: 1 });
    });
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(NFT);
    expect(call.functionName).toBe('safeBatchTransferFrom');
    expect(call.args).toEqual([WALLET, GATE, [3n, 2n, 1n], [1n, 2n, 2n], '0x']);
    const success = fns.addToast.mock.calls.map((c) => c[0]).find((t) => t.type === 'success');
    expect(success.title).toBe('Steps Locked');
    expect(result.current.phase).toBe('idle');
  });

  it('lock with equal prices: tie-break EYE → SCX → FLX', async () => {
    state.prices = { EYE: 5n, SCX: 5n, Flax: 5n };
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.lock({ EYE: 0, SCX: 1, FLX: 2 });
    });
    expect(fns.writeContractAsync.mock.calls[0][0].args[2]).toEqual([2n, 3n]);
  });

  it('extend (mine): same transfer, "Lock Extended" toast', async () => {
    state.reads = reads({ lockInfo: ok([WALLET, 3n, true]) });
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.lock({ EYE: 1, SCX: 0, FLX: 0 });
    });
    expect(fns.writeContractAsync.mock.calls[0][0].args).toEqual([WALLET, GATE, [1n], [1n], '0x']);
    const success = fns.addToast.mock.calls.map((c) => c[0]).find((t) => t.type === 'success');
    expect(success.title).toBe('Lock Extended');
  });

  it('lock with nothing selected sends nothing', async () => {
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.lock({ EYE: 0, SCX: 0, FLX: 0 });
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
  });

  it('a reverted lock shows an error toast', async () => {
    state.receiptStatus = 'reverted';
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.lock({ EYE: 1, SCX: 0, FLX: 0 });
    });
    const titles = fns.addToast.mock.calls.map((c) => c[0].title);
    expect(titles).toContain('Lock Failed');
  });

  it('withdraw: only the ids with owed > 0', async () => {
    state.reads = reads({ owed: [0n, 2n, 1n] });
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.withdraw();
    });
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(GATE);
    expect(call.functionName).toBe('withdraw');
    expect(call.args).toEqual([[2n, 3n]]);
  });

  it('withdraw with nothing owed sends nothing', async () => {
    const { result } = renderHook(() => useStepLock());
    await act(async () => {
      await result.current.withdraw();
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
  });
});

describe('STEP_LOCK_TRANSFER_ABI decodes gate errors bubbled through NFTMinterV2', () => {
  function revert(errorName: string, args: readonly unknown[]): BaseError {
    const data = encodeErrorResult({
      abi: STEP_LOCK_TRANSFER_ABI,
      errorName,
      args,
    } as unknown as Parameters<typeof encodeErrorResult>[0]);
    const inner = new ContractFunctionRevertedError({ abi: STEP_LOCK_TRANSFER_ABI, data, functionName: 'safeBatchTransferFrom' });
    return new BaseError('Execution reverted', { cause: inner });
  }

  const cases: [string, readonly unknown[], RegExp][] = [
    ['StepLock__RelockCooldown', [BigInt(NOW)], /cooling down.*allowed from/i],
    ['StepLock__Locked', [OTHER, 4n], /holds a live lock on the next 4 steps/i],
    ['StepLock__LockRecorded', [OTHER], /lapsed but is still recorded/i],
    ['StepLock__WouldBeLapsed', [4n, 3n], /4 steps have already arrived/i],
    ['StepLock__ExceedsMaxReserved', [11n, 10n], /at most 10 steps/i],
    ['StepLock__ExceedsMaxFreePerBatch', [50n, 50n], /below the batch limit/i],
    ['StepLock__NotEnabled', [], /switched off/i],
    ['StepLock__NothingOwed', [], /no protocol NFTs to collect/i],
    ['StepLock__OperatorNotHolder', [OTHER, WALLET], /wallet that holds them/i],
  ];
  for (const [name, args, message] of cases) {
    it(`maps ${name}`, () => {
      const decoded = decodeContractError(revert(name, args));
      expect(decoded.errorName).toBe(name);
      expect(decoded.message).toMatch(message);
    });
  }
});
