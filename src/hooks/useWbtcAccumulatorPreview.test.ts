import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const ACC = '0x00000000000000000000000000000000000000a5';
const QUOTER = '0x00000000000000000000000000000000000000f2';
const USDC = '0x00000000000000000000000000000000000000c6';
const WBTC = '0x00000000000000000000000000000000000000b7';
const ZERO = '0x0000000000000000000000000000000000000000';

type MultiCall = {
  contracts: { address?: string; functionName: string; args?: unknown[] }[];
  allowFailure?: boolean;
  query?: { enabled?: boolean; refetchInterval?: unknown };
};
type SingleCall = { address?: string; functionName: string; args?: unknown[]; query?: { enabled?: boolean; refetchInterval?: unknown } };

const state = vi.hoisted(() => ({
  addresses: {} as Record<string, string>,
  polling: true,
  multi: undefined as unknown,
  quote: undefined as unknown,
  quoteError: false,
  multiCalls: [] as MultiCall[],
  quoteCalls: [] as SingleCall[],
}));

vi.mock('wagmi', () => ({
  useReadContracts: (config: MultiCall) => {
    state.multiCalls.push(config);
    if (config.query?.enabled === false) return { data: undefined, isLoading: false, isError: false, refetch: vi.fn() };
    return { data: state.multi, isLoading: false, isError: false, refetch: vi.fn() };
  },
  useReadContract: (config: SingleCall) => {
    state.quoteCalls.push(config);
    if (config.query?.enabled === false) return { data: undefined, isError: false, refetch: vi.fn() };
    return { data: state.quote, isError: state.quoteError, refetch: vi.fn() };
  },
}));
vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: state.addresses }),
}));
vi.mock('../contexts/PollingContext', () => ({ usePolling: () => ({ isPollingEnabled: state.polling }) }));

import { applyBpsFloor, useWbtcAccumulatorPreview, WBTC_BUY_MIN_USDC } from './useWbtcAccumulatorPreview';

beforeEach(() => {
  state.addresses = { UsdcToWbtcAccumulator: ACC, UniswapV3QuoterV2: QUOTER, USDC, WBTC };
  state.polling = true;
  state.multi = [50_000_000n, 12_345n, 3000];
  state.quote = [60_000n, 0n, 0, 0n];
  state.quoteError = false;
  state.multiCalls = [];
  state.quoteCalls = [];
});

describe('applyBpsFloor', () => {
  it('floors the quote at the script default 50 bp', () => {
    expect(applyBpsFloor(10_000n)).toBe(9_950n);
    expect(applyBpsFloor(60_000n)).toBe(59_700n);
    expect(applyBpsFloor(1n)).toBe(0n);
  });
});

describe('useWbtcAccumulatorPreview', () => {
  it('batches balances + poolFee into one multicall on the 12 s heartbeat', () => {
    renderHook(() => useWbtcAccumulatorPreview());
    const call = state.multiCalls.at(-1)!;
    expect(call.contracts.map((c) => c.functionName)).toEqual(['balanceOf', 'balanceOf', 'poolFee']);
    expect(call.contracts[0]).toMatchObject({ address: USDC, args: [ACC] });
    expect(call.contracts[1]).toMatchObject({ address: WBTC, args: [ACC] });
    expect(call.allowFailure).toBe(false);
    expect(call.query).toEqual({ enabled: true, refetchInterval: 12_000 });
  });

  it('respects usePolling: no refetch interval when real-time updates are off', () => {
    state.polling = false;
    renderHook(() => useWbtcAccumulatorPreview());
    expect(state.multiCalls.at(-1)!.query?.refetchInterval).toBe(false);
    expect(state.quoteCalls.at(-1)!.query?.refetchInterval).toBe(false);
  });

  it('quotes the whole USDC balance on QuoterV2 at the accumulator fee and floors it', () => {
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    const q = state.quoteCalls.at(-1)!;
    expect(q.address).toBe(QUOTER);
    expect(q.functionName).toBe('quoteExactInputSingle');
    expect(q.args).toEqual([{ tokenIn: USDC, tokenOut: WBTC, amountIn: 50_000_000n, fee: 3000, sqrtPriceLimitX96: 0n }]);
    expect(result.current).toMatchObject({
      active: true,
      quoterLive: true,
      usdcBalance: 50_000_000n,
      wbtcAccumulated: 12_345n,
      quotedWbtc: 60_000n,
      minWbtcOut: 59_700n,
      belowThreshold: false,
    });
  });

  it('flags a non-zero balance below the 10 USDC threshold', () => {
    state.multi = [WBTC_BUY_MIN_USDC - 1n, 0n, 3000];
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    expect(result.current.belowThreshold).toBe(true);
  });

  it('is not below threshold at exactly 10 USDC, nor at zero', () => {
    state.multi = [WBTC_BUY_MIN_USDC, 0n, 3000];
    expect(renderHook(() => useWbtcAccumulatorPreview()).result.current.belowThreshold).toBe(false);
    state.multi = [0n, 0n, 3000];
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    expect(result.current.belowThreshold).toBe(false);
    // quotePool-style guard: nothing to quote at zero.
    expect(state.quoteCalls.at(-1)!.query?.enabled).toBe(false);
    expect(result.current.quotedWbtc).toBeUndefined();
  });

  it('marks the quoter unavailable and skips the quote when its book entry is zero', () => {
    state.addresses = { ...state.addresses, UniswapV3QuoterV2: ZERO };
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    expect(result.current.quoterLive).toBe(false);
    expect(state.quoteCalls.at(-1)!.query?.enabled).toBe(false);
    expect(result.current.quotedWbtc).toBeUndefined();
  });

  it('is inactive and issues no reads when the accumulator book entry is zero', () => {
    state.addresses = { ...state.addresses, UsdcToWbtcAccumulator: ZERO };
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    expect(result.current.active).toBe(false);
    expect(state.multiCalls.every((c) => c.query?.enabled === false)).toBe(true);
    expect(state.quoteCalls.every((c) => c.query?.enabled === false)).toBe(true);
  });

  it('surfaces a failed quote', () => {
    state.quoteError = true;
    state.quote = undefined;
    const { result } = renderHook(() => useWbtcAccumulatorPreview());
    expect(result.current.quoteError).toBe(true);
  });
});
