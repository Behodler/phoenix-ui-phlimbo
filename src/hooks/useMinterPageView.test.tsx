import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMinterPageView } from './useMinterPageView';

const ACCUMULATOR = '0x7a2088a1bFc9d81c55368AE168C2C02570cB814F';
const ZERO = '0x0000000000000000000000000000000000000000';
const VIEW_ROUTER = '0x00000000000000000000000000000000000000a7';
const MINT_PAGE_VIEW = '0x00000000000000000000000000000000000000b8';

const state = vi.hoisted(() => ({
  addresses: {} as Record<string, string>,
  raw: [] as bigint[],
}));

vi.mock('wagmi', () => ({
  useAccount: () => ({ address: '0x00000000000000000000000000000000000000c1' }),
  useReadContract: ({ functionName }: { functionName: string }) =>
    functionName === 'pages'
      ? { data: MINT_PAGE_VIEW, isLoading: false, isError: false, error: null }
      : { data: state.raw, isLoading: false, isError: false, error: null, refetch: vi.fn() },
}));

vi.mock('../contexts/ContractAddressContext', () => ({
  useContractAddresses: () => ({ addresses: state.addresses }),
}));

/** 39-field getData() with the WBTC row (offsets 24–29) set to a 6-dp USDC price/balance. */
function rawData(): bigint[] {
  const data = new Array<bigint>(39).fill(0n);
  data[24] = 0n; // allowance
  data[25] = 12_345_678n; // price: 12.345678 USDC (6 dp)
  data[26] = 2n; // growth bps
  data[27] = 500_000_000n; // balance: 500 USDC (6 dp)
  data[28] = 1n; // nft balance
  data[29] = 5n; // dispatcher index
  data[30 + 1] = 1_000_000n; // ratchet price (USDC)
  return data;
}

beforeEach(() => {
  state.raw = rawData();
});

describe('useMinterPageView — Bitcoin Buildup (WBTC row) decimals', () => {
  it('parses the WBTC row at 6 dp when UsdcToWbtcAccumulator is live', () => {
    state.addresses = { ViewRouter: VIEW_ROUTER, UsdcToWbtcAccumulator: ACCUMULATOR };
    const { result } = renderHook(() => useMinterPageView());
    const row = result.current.data!.WBTC;
    expect(row.decimals).toBe(6);
    expect(row.price).toBe('12.345678');
    expect(row.balance).toBe('500');
    expect(row.priceRaw).toBe(12_345_678n);
    expect(row.dispatcherIndex).toBe(5);
  });

  it('parses the WBTC row at 8 dp while UsdcToWbtcAccumulator is the zero address', () => {
    state.addresses = { ViewRouter: VIEW_ROUTER, UsdcToWbtcAccumulator: ZERO };
    const { result } = renderHook(() => useMinterPageView());
    const row = result.current.data!.WBTC;
    expect(row.decimals).toBe(8);
    expect(row.price).toBe('0.12345678');
    expect(row.balance).toBe('5');
  });

  it('leaves the other rows at their own decimals either way', () => {
    state.addresses = { ViewRouter: VIEW_ROUTER, UsdcToWbtcAccumulator: ACCUMULATOR };
    const { result } = renderHook(() => useMinterPageView());
    const data = result.current.data!;
    expect([data.EYE, data.SCX, data.Flax, data.USDC].map((r) => r.decimals)).toEqual([6, 6, 6, 6]);
    expect(data.USDS.decimals).toBe(18);
    expect(data.USDC.price).toBe('1');
  });
});
