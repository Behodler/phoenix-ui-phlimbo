import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { encodeAbiParameters, encodeEventTopics, zeroAddress } from 'viem';
import { batchNftMinterNudgeDiscountAbi } from '@behodler/phase2-wagmi-hooks';
import { useDiscountBatchMinter, maxPaymentFor } from './useDiscountBatchMinter';

const WALLET = '0x00000000000000000000000000000000000000a1';
const MINTER = '0x4914000000000000000000000000000000089c1a';
const USDS = '0x00000000000000000000000000000000000000d5';
const BONUS = [
  '0x00000000000000000000000000000000000000b1',
  '0x00000000000000000000000000000000000000b2',
] as const;
const ONE = 10n ** 18n;
const DISCOUNT_TOKEN = '0x00000000000000000000000000000000000000c6';
const READ_AT_MS = 1_763_553_600_000;

type Reads = readonly unknown[];

/** previewBatch, previewBoost, discountPercent, cap, perPoint, maxBoost, dispatcherIndex, paused, bonusTokens, discountToken. */
function reads({
  free = 12n,
  total = 24n,
  paid = 12n,
  paidCost = 1_200n * ONE,
  boost = 0,
  effective = 50,
  discountPercent = 50,
  cap = 50n,
  perPoint = 3n,
  maxBoost = 0,
  dispatcherIndex = 4n,
  paused = false,
  bonus = BONUS as readonly string[],
  discountToken = DISCOUNT_TOKEN as string,
  lockedOut = undefined as boolean | undefined,
} = {}): Reads {
  const preview = [free, total, paid, paidCost, 0n, 999n * ONE, 7_000_000n];
  return [
    // previewBatchFor (lockable minter) appends `lockedOut`.
    lockedOut === undefined ? preview : [...preview, lockedOut],
    [0n, boost, effective, 1_000_000n],
    discountPercent,
    cap,
    perPoint,
    maxBoost,
    dispatcherIndex,
    paused,
    bonus,
    discountToken,
  ];
}

const state = vi.hoisted(() => ({
  minter: '' as string,
  lockableMinter: undefined as string | undefined,
  gate: undefined as string | undefined,
  lockInfo: undefined as readonly [string, bigint, boolean] | undefined,
  lockReadEnabled: [] as (boolean | undefined)[],
  wallet: '' as string | undefined,
  reads: undefined as Reads | undefined,
  freshReads: undefined as Reads | undefined,
  readsEnabled: [] as (boolean | undefined)[],
  readContracts: [] as { functionName: string }[][],
  dataUpdatedAt: 0,
  balance: undefined as bigint | undefined,
  allowance: 0n,
  receiptLogs: [] as unknown[],
  receiptStatus: 'success',
  shownBonus: [] as { address: string; totalRaw: bigint }[],
  freshBonus: [] as bigint[],
}));

const fns = vi.hoisted(() => ({
  writeContractAsync: vi.fn(),
  approve: vi.fn(),
  addToast: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
  refetchMinterView: vi.fn(),
  readBonusAmounts: vi.fn(),
}));

vi.mock('./useDiscountBonusTokens', () => ({
  useDiscountBonusTokens: () => ({ tokens: [], all: state.shownBonus, usdTotal: 0, isPartial: false }),
  readBonusAmounts: fns.readBonusAmounts,
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: state.wallet }),
  usePublicClient: () => ({ waitForTransactionReceipt: fns.waitForTransactionReceipt, readContract: vi.fn() }),
  useWriteContract: () => ({ writeContractAsync: fns.writeContractAsync }),
  useReadContract: ({ functionName, query }: { functionName: string; query?: { enabled?: boolean } }) => {
    if (functionName === 'lockInfo') state.lockReadEnabled.push(query?.enabled);
    if (query?.enabled === false || functionName !== 'lockInfo') return { data: undefined, refetch: vi.fn() };
    return { data: state.lockInfo, refetch: vi.fn() };
  },
  useReadContracts: ({ contracts, query }: { contracts: { functionName: string }[]; query?: { enabled?: boolean } }) => {
    state.readsEnabled.push(query?.enabled);
    state.readContracts.push(contracts);
    // Mirrors wagmi: a disabled query never resolves data (and dataUpdatedAt stays 0).
    if (query?.enabled === false) return { data: undefined, dataUpdatedAt: 0, refetch: vi.fn() };
    return {
      data: state.reads,
      dataUpdatedAt: state.dataUpdatedAt,
      refetch: vi.fn(async () => {
        if (state.freshReads) state.reads = state.freshReads;
        return { data: state.reads };
      }),
    };
  },
}));

vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({
    addresses: {
      NudgeDiscountBatchMinter: state.minter,
      NudgeDiscountLockableBatchMinter: state.lockableMinter,
      StepLockGate: state.gate,
      USDS,
      USDC: '0x00000000000000000000000000000000000000c6',
    },
    networkType: 'local',
  }),
}));
vi.mock('../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: true }) }));
vi.mock('../components/ui/ToastProvider', () => ({ useToast: () => ({ addToast: fns.addToast }) }));
vi.mock('./useMinterPageView', () => ({
  useMinterPageView: () => ({
    data: {
      // A decoy row on a different index: matching must be by dispatcherIndex.
      USDC: { priceRaw: 5n * 10n ** 6n, growthBasisPoints: 0, dispatcherIndex: 5, decimals: 6 },
      USDS: { priceRaw: 100n * ONE, growthBasisPoints: 10, dispatcherIndex: 4, decimals: 18 },
    },
    refetch: fns.refetchMinterView,
  }),
}));
vi.mock('./useContractInteractions', () => ({
  useTokenBalance: () => ({ balance: state.balance, refetch: vi.fn() }),
  useTokenAllowance: () => ({
    allowance: state.allowance,
    refetch: vi.fn(async () => ({ data: state.allowance })),
  }),
  useTokenApproval: () => ({ approve: fns.approve }),
}));
vi.mock('../utils/logger', () => ({
  log: { debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

function batchMintedLog(free: bigint, paid: bigint) {
  return {
    address: MINTER,
    topics: encodeEventTopics({
      abi: batchNftMinterNudgeDiscountAbi,
      eventName: 'BatchMinted',
      args: { recipient: WALLET },
    }),
    data: encodeAbiParameters(
      [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
      [free, paid, 1n, 2n, 3n]
    ),
    blockHash: '0x' + '11'.repeat(32),
    blockNumber: 1n,
    logIndex: 0,
    transactionHash: '0x' + '22'.repeat(32),
    transactionIndex: 0,
    removed: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.minter = MINTER;
  state.lockableMinter = undefined;
  state.gate = undefined;
  state.lockInfo = undefined;
  state.lockReadEnabled = [];
  state.wallet = WALLET;
  state.reads = reads();
  state.shownBonus = [];
  state.freshBonus = [5n * ONE, 7n * ONE];
  fns.readBonusAmounts.mockImplementation(async () => state.freshBonus);
  state.freshReads = undefined;
  state.readsEnabled = [];
  state.readContracts = [];
  state.dataUpdatedAt = READ_AT_MS;
  state.balance = 10_000n * ONE;
  state.allowance = 0n;
  state.receiptLogs = [batchMintedLog(12n, 12n)];
  fns.approve.mockResolvedValue('0xa99');
  fns.writeContractAsync.mockResolvedValue('0xb99');
  fns.waitForTransactionReceipt.mockImplementation(async ({ hash }: { hash: string }) => ({
    status: state.receiptStatus,
    logs: hash === '0xb99' ? state.receiptLogs : [],
  }));
  state.receiptStatus = 'success';
});

describe('useDiscountBatchMinter — reads', () => {
  it('zero address → unavailable, reads disabled', () => {
    state.minter = zeroAddress;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.status).toBe('unavailable');
    expect(result.current.quote).toBeUndefined();
    expect(state.readsEnabled.every((e) => e === false)).toBe(true);
  });

  it('loading until the reads resolve', () => {
    state.reads = undefined;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.status).toBe('loading');
  });

  it('ready: quote from previewBatch/previewBoost, payment matched by dispatcherIndex', () => {
    const { result } = renderHook(() => useDiscountBatchMinter());
    const r = result.current;
    expect(r.status).toBe('ready');
    expect(r.quote).toMatchObject({ total: 24, free: 12, paid: 12, totalRaw: 24n, boost: 0, paidCostRaw: 1_200n * ONE });
    // Boost 0 → effective % is the base discountPercent.
    expect(r.quote?.effectivePercent).toBe(50);
    expect(r.config).toMatchObject({ discountPercent: 50, maxFreePerBatch: 50, overflowNFTsPerBoostPoint: 3, maxBoost: 0, dispatcherIndex: 4, paused: false });
    expect(r.payment).toMatchObject({ address: USDS, symbol: 'USDS', decimals: 18, priceRaw: 100n * ONE, growthBps: 10 });
    expect(r.maxPaymentRaw).toBe(1_224n * ONE);
    expect(r.blocker).toBeNull();
  });

  it('boosted: effective % comes from previewBoost', () => {
    state.reads = reads({ free: 50n, total: 84n, paid: 34n, boost: 10, effective: 60, maxBoost: 10 });
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.quote).toMatchObject({ boost: 10, effectivePercent: 60, total: 84 });
  });

  it('free == 0 → no-discount', () => {
    state.reads = reads({ free: 0n, total: 0n, paid: 0n, paidCost: 0n, effective: 0 });
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.status).toBe('no-discount');
    expect(result.current.blocker).toBe('no-discount');
  });

  it('paused → paused blocker', () => {
    state.reads = reads({ paused: true });
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.blocker).toBe('paused');
  });

  it('disconnected → disconnected blocker', () => {
    state.wallet = undefined;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.blocker).toBe('disconnected');
  });

  it('balance below maxPayment (not just paidCost) → insufficient-balance', () => {
    state.balance = 1_210n * ONE; // covers paidCost (1,200) but not the 1,224 budget
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.blocker).toBe('insufficient-balance');
  });

  it('reads discountToken() in the same multicall and exposes it on config', () => {
    const { result } = renderHook(() => useDiscountBatchMinter());
    const names = state.readContracts.at(-1)?.map((c) => c.functionName);
    expect(names?.at(-1)).toBe('discountToken');
    expect(names).toContain('previewBatch');
    expect(result.current.config?.discountToken).toBe(DISCOUNT_TOKEN);
    // Existing fields are unchanged by the extra read.
    expect(result.current.config?.bonusTokens).toEqual(BONUS);
  });

  it('exposes the fund and its read time (dataUpdatedAt) as fundReadAtMs', () => {
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.fund).toEqual({ potUsdRaw: 999n * ONE, nextStepUsdcRaw: 7_000_000n, reservedUsdcRaw: 1_000_000n });
    expect(result.current.fundReadAtMs).toBe(READ_AT_MS);
  });

  it('fundReadAtMs is 0 before any read', () => {
    state.minter = zeroAddress;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.fund).toBeUndefined();
    expect(result.current.fundReadAtMs).toBe(0);
  });

  it('maxPaymentFor adds 2%', () => {
    expect(maxPaymentFor(10_000n)).toBe(10_200n);
  });
});

describe('useDiscountBatchMinter — mint', () => {
  it('approves maxPayment when the allowance is short, then batchMints with live args', async () => {
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });

    const maxPayment = maxPaymentFor(1_200n * ONE);
    expect(fns.approve).toHaveBeenCalledWith(USDS, MINTER, maxPayment);
    expect(fns.writeContractAsync).toHaveBeenCalledTimes(1);
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(MINTER);
    expect(call.functionName).toBe('batchMint');
    expect(call.args).toEqual([24n, 0, WALLET, maxPayment, BONUS, [5n * ONE, 7n * ONE]]);
    expect(fns.approve.mock.invocationCallOrder[0]).toBeLessThan(
      fns.writeContractAsync.mock.invocationCallOrder[0]
    );

    const success = fns.addToast.mock.calls.map((c) => c[0]).find((t) => t.type === 'success' && t.title === 'Discount Batch Minted');
    expect(success.description).toBe('24 NFTs minted: 12 covered by the discount fund, 12 paid.');
    expect(success.action.label).toBe('View Transaction');
    expect(fns.refetchMinterView).toHaveBeenCalled();
    expect(result.current.phase).toBe('idle');
  });

  it('skips the approval when the allowance already covers maxPayment', async () => {
    state.allowance = maxPaymentFor(1_200n * ONE);
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.approve).not.toHaveBeenCalled();
    expect(fns.writeContractAsync).toHaveBeenCalledTimes(1);
  });

  it('passes the live boost as quotedBoost and the live bonus order', async () => {
    const bonus = [BONUS[1], BONUS[0], '0x00000000000000000000000000000000000000b3'];
    state.reads = reads({ free: 50n, total: 84n, paid: 34n, paidCost: 3_400n * ONE, boost: 10, effective: 60, maxBoost: 10, bonus });
    state.allowance = 10n ** 30n;
    state.freshBonus = [1n, 2n, 3n];
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync.mock.calls[0][0].args).toEqual([
      84n,
      10,
      WALLET,
      maxPaymentFor(3_400n * ONE),
      bonus,
      [1n, 2n, 3n],
    ]);
  });

  it('signs the fresh bonus payouts as bonusMinRewards, read against the live order', async () => {
    state.allowance = 10n ** 30n;
    state.shownBonus = [{ address: BONUS[0], totalRaw: 4n * ONE }, { address: BONUS[1], totalRaw: 7n * ONE }];
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.readBonusAmounts).toHaveBeenCalledWith(expect.anything(), MINTER, BONUS);
    expect(fns.writeContractAsync.mock.calls[0][0].args[5]).toEqual([5n * ONE, 7n * ONE]);
  });

  it('a bonus payout below what was shown → no transaction, warning toast', async () => {
    state.allowance = 10n ** 30n;
    state.shownBonus = [{ address: BONUS[0], totalRaw: 5n * ONE }, { address: BONUS[1], totalRaw: 9n * ONE }];
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
    expect(fns.approve).not.toHaveBeenCalled();
    expect(fns.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Bonus Updated' }));
  });

  it('changed total on the pre-sign re-read → no transaction, warning toast', async () => {
    state.freshReads = reads({ free: 13n, total: 26n, paid: 13n });
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.approve).not.toHaveBeenCalled();
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
    expect(fns.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Batch Updated' }));
  });

  it('changed boost (same total) on the pre-sign re-read → no transaction', async () => {
    state.freshReads = reads({ boost: 1, effective: 51 });
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
    expect(fns.addToast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Batch Updated' }));
  });

  it('does nothing while blocked', async () => {
    state.reads = reads({ paused: true });
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
  });

  it('a reverted mint receipt raises an error toast, not success', async () => {
    state.allowance = 10n ** 30n;
    state.receiptStatus = 'reverted';
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    const titles = fns.addToast.mock.calls.map((c) => c[0].title);
    expect(titles).toContain('Mint Failed');
    expect(titles).not.toContain('Discount Batch Minted');
  });
});

describe('useDiscountBatchMinter — lockable minter and step lock (story 107)', () => {
  const LOCKABLE = '0xc4fe39a1588807cff8d8897050c39f065ebab0b8';
  const GATE = '0xa4ae77554847958ac0854f06601267c9f9c75dfd';
  const OTHER = '0x00000000000000000000000000000000000000e7';

  beforeEach(() => {
    state.lockableMinter = LOCKABLE;
    state.gate = GATE;
    state.reads = reads({ lockedOut: false });
  });

  it('prefers the lockable minter and quotes with previewBatchFor(wallet)', () => {
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.minter).toBe(LOCKABLE);
    expect(result.current.lockable).toBe(true);
    const first = state.readContracts.at(-1)?.[0] as unknown as { functionName: string; args: unknown[]; address: string };
    expect(first.functionName).toBe('previewBatchFor');
    expect(first.args).toEqual([WALLET]);
    expect(first.address).toBe(LOCKABLE);
    expect(state.lockReadEnabled.at(-1)).toBe(true);
  });

  it('fallback: lockable key zero → original minter, previewBatch, no lockInfo read', () => {
    state.lockableMinter = zeroAddress;
    state.reads = reads();
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.minter).toBe(MINTER);
    expect(result.current.lockable).toBe(false);
    expect(state.readContracts.at(-1)?.[0].functionName).toBe('previewBatch');
    expect(state.lockReadEnabled.every((e) => e === false)).toBe(true);
    expect(result.current.mode).toBe('public');
  });

  it('a. holder claim: the wallet holds a live lock with free > 0 → mode claim, no blocker', () => {
    state.lockInfo = [WALLET, 5n, true];
    state.reads = reads({ free: 3n, total: 6n, paid: 3n, paidCost: 300n * ONE, lockedOut: false });
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.mode).toBe('claim');
    expect(result.current.lock).toEqual({ holder: WALLET, reserved: 5, live: true });
    expect(result.current.status).toBe('ready');
    expect(result.current.blocker).toBeNull();
  });

  it('a. holder claim mints on the lockable minter with the previewBatchFor values', async () => {
    state.lockInfo = [WALLET, 5n, true];
    state.reads = reads({ free: 3n, total: 6n, paid: 3n, paidCost: 300n * ONE, lockedOut: false });
    state.allowance = 10n ** 30n;
    state.receiptLogs = [];
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    const call = fns.writeContractAsync.mock.calls[0][0];
    expect(call.address).toBe(LOCKABLE);
    expect(call.functionName).toBe('batchMint');
    expect(call.args).toEqual([6n, 0, WALLET, maxPaymentFor(300n * ONE), BONUS, [5n * ONE, 7n * ONE]]);
    const success = fns.addToast.mock.calls.map((c) => c[0]).find((t) => t.type === 'success');
    expect(success.title).toBe('Lock Claimed');
  });

  it('a. a lapsed lock held by this wallet is not a claim (public batch)', () => {
    state.lockInfo = [WALLET, 2n, false];
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.mode).toBe('public');
    expect(result.current.blocker).toBeNull();
  });

  it('b. locked out: previewBatchFor(wallet).lockedOut → status locked-out, blocker locked-out', () => {
    state.lockInfo = [OTHER, 4n, true];
    state.reads = reads({ free: 0n, total: 0n, paid: 0n, paidCost: 0n, lockedOut: true });
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.status).toBe('locked-out');
    expect(result.current.blocker).toBe('locked-out');
    expect(result.current.mode).toBe('locked-out');
  });

  it('b. a lock appearing between quote and signature stops the mint', async () => {
    state.freshReads = reads({ free: 0n, total: 0n, paid: 0n, paidCost: 0n, lockedOut: true });
    const { result } = renderHook(() => useDiscountBatchMinter());
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync).not.toHaveBeenCalled();
    expect(fns.addToast).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning', title: 'Batch Locked' }));
  });

  it('c. no lock: public batch, ordinary success toast', async () => {
    state.allowance = 10n ** 30n;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(result.current.mode).toBe('public');
    await act(async () => {
      await result.current.mint();
    });
    expect(fns.writeContractAsync.mock.calls[0][0].address).toBe(LOCKABLE);
    const success = fns.addToast.mock.calls.map((c) => c[0]).find((t) => t.type === 'success');
    expect(success.title).toBe('Discount Batch Minted');
  });

  it('disconnected: previewBatchFor is read for the zero address', () => {
    state.wallet = undefined;
    renderHook(() => useDiscountBatchMinter());
    const first = state.readContracts.at(-1)?.[0] as unknown as { args: unknown[] };
    expect(first.args).toEqual([zeroAddress]);
  });

  it('gate zero address: no lockInfo read, mode stays public', () => {
    state.gate = zeroAddress;
    const { result } = renderHook(() => useDiscountBatchMinter());
    expect(state.lockReadEnabled.every((e) => e === false)).toBe(true);
    expect(result.current.lock).toBeUndefined();
    expect(result.current.mode).toBe('public');
  });
});
